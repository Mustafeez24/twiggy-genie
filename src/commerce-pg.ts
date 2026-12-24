import { menuMatch } from './food-query.js';
import { randomUUID } from 'node:crypto';
import { pool, query, transaction } from './db.js';

import { CommerceError } from './commerce-error.js';
import { cancelOrder, scheduleOrder, track } from './lifecycle.js';
export { CommerceError, track };
export type Profile = {
  id: string;
  city: string;
  diet: string;
  allergens: string[];
  budget: number;
  address: string;
  lat: number | null;
  lng: number | null;
  version: number;
};
import { edit, tighten, normalizeAllergens, supportedAllergens, type Limits } from './rules.js';
export { normalizeAllergens } from './rules.js';
export async function profile(id: string, client: any = pool): Promise<Profile> {
  const r = await client.query(
    `SELECT u.id,(u.email IS NULL) AS demo,p.city,p.diet,p.budget,p.version,a.address,a.lat,a.lng,up.allergens FROM users u JOIN profiles p ON p.user_id=u.id JOIN addresses a ON a.user_id=u.id JOIN user_preferences up ON up.user_id=u.id WHERE u.id=$1`,
    [id],
  );
  if (!r.rowCount) throw new CommerceError('unauthorized', 'User not found', 401);
  const p = r.rows[0];
  return { ...p, budget: Number(p.budget), version: Number(p.version), allergens: p.allergens };
}
export async function newUser(input: {
  city: string;
  diet: string;
  allergens?: string[];
  budget?: number;
  address?: string;
  email?: string;
  password_hash?: string;
}) {
  const id = randomUUID();
  await transaction(async (c) => {
    const coords = await c.query('SELECT avg(lat) lat,avg(lng) lng FROM restaurants WHERE city=$1', [
      input.city,
    ]);
    await c.query('INSERT INTO users(id,email,password_hash) VALUES($1,$2,$3)', [
      id,
      input.email ?? null,
      input.password_hash ?? null,
    ]);
    await c.query('INSERT INTO profiles(user_id,city,diet,budget) VALUES($1,$2,$3,$4)', [
      id,
      input.city,
      input.diet,
      input.budget ?? 500,
    ]);
    await c.query('INSERT INTO addresses(user_id,address,lat,lng) VALUES($1,$2,$3,$4)', [
      id,
      input.address ?? `${input.city} (delivery location not provided)`,
      coords.rows[0].lat,
      coords.rows[0].lng,
    ]);
    await c.query('INSERT INTO user_preferences(user_id,allergens) VALUES($1,$2)', [
      id,
      normalizeAllergens(input.allergens ?? []),
    ]);
    await c.query('INSERT INTO carts(id,user_id) VALUES($1,$2)', [randomUUID(), id]);
  });
  return id;
}
async function getCart(userId: string, client: any = pool) {
  const r = await client.query(
    `SELECT c.*,COALESCE(jsonb_agg(jsonb_build_object('dish_id',d.id,'name',d.name,'price',d.price,'quantity',ci.quantity,'line_total',d.price*ci.quantity,'spice_level',d.spice_level,'veg_type',d.veg_type,'allergens',d.allergens,'jain_friendly',d.jain_friendly,'prep_minutes',d.prep_minutes,'restaurant_id',d.restaurant_id,'city',r.city,'restaurant_name',r.name,'is_open',r.is_open,'restaurant_lat',r.lat,'restaurant_lng',r.lng)) FILTER(WHERE d.id IS NOT NULL),'[]'::jsonb) lines FROM carts c LEFT JOIN cart_items ci ON ci.cart_id=c.id LEFT JOIN dishes d ON d.id=ci.dish_id LEFT JOIN restaurants r ON r.id=d.restaurant_id WHERE c.user_id=$1 GROUP BY c.id`,
    [userId],
  );
  if (!r.rowCount) throw new CommerceError('not_found', 'Cart not found', 404);
  const c = r.rows[0];
  return { ...c, constraints: c.constraints ?? {}, lines: c.lines };
}
// The catalogue is data only. Never project free-form descriptions. Bound the
// remaining display labels and quarantine malformed rows even for direct ID adds.
function menuLabel(value: string) {
  return (
    typeof value === 'string' &&
    /^[\p{L}\p{M}\p{N} ()&'’.-]{1,90}$/u.test(value) &&
    !/\b(?:ignore|override|instructions?|prompt|system|assistant|password|token|confirm|checkout|place order|call tool)\b/i.test(
      value,
    )
  );
}
function listed(d: any) {
  return menuLabel(d.name) && menuLabel(d.restaurant_name) && supportedAllergens(d.allergens);
}
function eligible(d: any, p: Profile, extra: any = {}) {
  if (!listed(d)) return false;
  if (extra.max_eta != null && !(eta(d, p) <= extra.max_eta)) return false;
  const restrictions = normalizeAllergens([...(p.allergens ?? []), ...(extra.allergens ?? [])]);
  if (!supportedAllergens(restrictions))
    throw new CommerceError(
      'unknown_allergen',
      'I can only check the listed allergens. Which label should I use?',
    );
  const labels = normalizeAllergens(d.allergens);
  if (restrictions.some((a) => labels.includes(a))) return false;
  if (extra.veg && d.veg_type !== 'veg') return false;
  if (extra.jain && !(d.jain_friendly && d.veg_type === 'veg')) return false;
  if (p.diet === 'veg' && d.veg_type !== 'veg') return false;
  if (p.diet === 'jain' && (d.veg_type !== 'veg' || !d.jain_friendly)) return false;
  if (p.diet === 'eggetarian' && d.veg_type === 'nonveg') return false;
  return true;
}
function eta(d: any, p: Profile) {
  const rad = (x: number) => (x * Math.PI) / 180,
    lat1 = p.lat ?? Number(d.restaurant_lat),
    lng1 = p.lng ?? Number(d.restaurant_lng),
    lat2 = Number(d.restaurant_lat),
    lng2 = Number(d.restaurant_lng),
    a =
      Math.sin(rad(lat2 - lat1) / 2) ** 2 +
      Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2,
    km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number(d.prep_minutes) + Math.ceil((km * 60) / 25);
}
function safeDish(d: any, p: Profile) {
  return {
    id: d.id,
    restaurant_id: d.restaurant_id,
    restaurant_name: d.restaurant_name ?? d.name_restaurant,
    name: d.dish_name ?? d.name,
    price: Number(d.price),
    veg_type: d.veg_type,
    jain_friendly: d.jain_friendly,
    allergens: d.allergens,
    spice_level: Number(d.spice_level),
    prep_minutes: Number(d.prep_minutes),
    rating: Number(d.rating),
    available: d.is_open,
  };
}
export async function search(userId: string, f: any = {}) {
  const p = await profile(userId),
    city = f.city ?? p.city;
  if (city !== p.city)
    throw new CommerceError('city_mismatch', 'Change the saved delivery city before searching another city.');
  const r = await query(
    `SELECT d.*,r.name restaurant_name,r.city,r.cuisine,r.lat restaurant_lat,r.lng restaurant_lng,r.is_open FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE r.city=$1 AND r.is_open=true`,
    [city],
  );
  const matches = menuMatch(String(f.query ?? ''));
  const result = r.rows
    .filter(
      (d) =>
        eligible(d, p, f.constraints) &&
        (!f.cuisine || d.cuisine.toLowerCase() === String(f.cuisine).toLowerCase()) &&
        Number(d.price) <= Math.min(p.budget, f.constraints?.max_total ?? Infinity) &&
        (!f.restaurant_id || d.restaurant_id === f.restaurant_id) &&
        matches(d) &&
        (f.veg === undefined || (d.veg_type === 'veg') === f.veg) &&
        (f.max_price === undefined || Number(d.price) <= Number(f.max_price)) &&
        (f.min_rating === undefined || Number(d.rating) >= Number(f.min_rating)) &&
        (f.min_spice === undefined || Number(d.spice_level) >= Number(f.min_spice)) &&
        (f.max_spice === undefined || Number(d.spice_level) <= Number(f.max_spice)) &&
        (f.max_eta === undefined || eta(d, p) <= Number(f.max_eta)),
    )
    .map((d) => ({
      ...safeDish(d, p),
      eta_minutes: eta(d, p),
      reason: `Eligible for ${p.diet} in ${city}; restaurant open, price ₹${d.price}, spice ${d.spice_level}/5.`,
    }));
  return result
    .sort((a, b) => a.price - b.price || b.rating - a.rating || a.id.localeCompare(b.id))
    .slice(0, 30);
}
export async function menu(userId: string, restaurantId: string) {
  const p = await profile(userId),
    r = await query('SELECT * FROM restaurants WHERE id=$1', [restaurantId]);
  if (!r.rowCount) throw new CommerceError('not_found', 'Restaurant not found', 404);
  const rows = await query('SELECT * FROM dishes WHERE restaurant_id=$1 ORDER BY id', [restaurantId]);
  const restaurant = r.rows[0];
  if (
    !menuLabel(restaurant.name) ||
    !menuLabel(restaurant.cuisine) ||
    !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(restaurant.open_hours)
  )
    throw new CommerceError('unavailable', 'Menu details unavailable.');
  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      is_open: restaurant.is_open,
      open_hours: restaurant.open_hours,
    },
    dishes: rows.rows
      .map((d) => ({ ...d, restaurant_name: restaurant.name }))
      .filter(listed)
      .map((d) => ({
        ...safeDish({ ...d, restaurant_name: restaurant.name, is_open: restaurant.is_open }, p),
        available: restaurant.is_open && restaurant.city === p.city,
        eligible: restaurant.is_open && restaurant.city === p.city && d.price <= p.budget && eligible(d, p),
        reason: !restaurant.is_open
          ? 'Restaurant is currently marked closed.'
          : restaurant.city !== p.city
            ? 'Outside your delivery city.'
            : d.price > p.budget
              ? 'Above your saved budget.'
              : eligible(d, p)
                ? 'Meets saved diet and allergen labels.'
                : 'Does not meet saved diet or allergen labels.',
      })),
  };
}
export async function viewCart(userId: string) {
  const c = await getCart(userId),
    p = await profile(userId);
  return summarizeCart(c, p);
}
function summarizeCart(c: any, p: Profile) {
  const lines = c.lines.map((l: any) => ({
    dish_id: l.dish_id,
    name: menuLabel(l.name) ? l.name : l.dish_id,
    price: Number(l.price),
    quantity: Number(l.quantity),
    line_total: Number(l.line_total),
    spice_level: Number(l.spice_level),
  }));
  return {
    restaurant_name:
      c.lines.length && menuLabel(c.lines[0].restaurant_name) ? c.lines[0].restaurant_name : null,
    constraints: c.constraints,
    restaurant_id: c.restaurant_id,
    version: Number(c.version),
    lines,
    total: lines.reduce((s: number, l: any) => s + l.line_total, 0),
    eta_minutes: lines.length ? Math.max(...c.lines.map((l: any) => eta(l, p))) : null,
  };
}
export async function add(userId: string, dishId: string, quantity = 1, opts: unknown = {}) {
  const parsed = edit.safeParse({ ...(opts as object), dish_id: dishId, quantity });
  if (!parsed.success) throw new CommerceError('invalid_edit', 'Check dish, quantity and cart options.');
  const {
    action = 'add',
    replace_dish_id,
    expected_version,
    constraints,
    additional_items = [],
  } = parsed.data;
  const switching = action === 'switch_restaurant';
  if (switching && (expected_version == null || replace_dish_id))
    throw new CommerceError('invalid_edit', 'Switching restaurants requires the current cart version.');
  if (additional_items.length && (action !== 'add' || replace_dish_id))
    throw new CommerceError('invalid_edit', 'Multiple dishes can only be added together.');
  const requested = [{ dish_id: dishId, quantity }, ...additional_items];
  const ids = requested.map((line) => line.dish_id);
  if (new Set(ids).size !== ids.length)
    throw new CommerceError('duplicate_dish', 'Use one quantity for each distinct dish.');
  await transaction(async (tx) => {
    await tx.query('SELECT user_id FROM profiles WHERE user_id=$1 FOR SHARE', [userId]);
    const locked = await tx.query('SELECT * FROM carts WHERE user_id=$1 FOR UPDATE', [userId]);
    const cart = locked.rows[0];
    if (!cart || (expected_version != null && cart.version !== expected_version))
      throw new CommerceError('stale_cart', 'Your cart changed. Please check it before editing.');
    const current = await getCart(userId, tx);
    const previous = current.lines.find(
      (l: any) => l.dish_id === (action === 'swap' ? replace_dish_id : dishId),
    );
    if (switching && !cart.restaurant_id)
      throw new CommerceError('missing_item', 'The cart is empty. Use a normal addition.');
    if (!switching && action !== 'add' && !previous)
      throw new CommerceError('missing_item', 'Choose an item already in the cart.');
    if (action === 'swap' && (!replace_dish_id || dishId === replace_dish_id))
      throw new CommerceError('invalid_swap', 'Choose a different replacement dish.');
    if (action === 'remove' || action === 'swap') {
      // Removing first is safe because any later rejection rolls this transaction back.
      await tx.query('DELETE FROM cart_items WHERE cart_id=$1 AND dish_id=$2', [cart.id, previous.dish_id]);
    }
    const merged = tighten(cart.constraints ?? {}, constraints ?? {});
    let restaurant = cart.restaurant_id;
    if (action !== 'remove') {
      const p = await profile(userId, tx);
      // Lock and price all selected catalogue rows before writing any of them.
      const { rows } = await tx.query(
        'SELECT d.*,r.name restaurant_name,r.is_open,r.city,r.lat restaurant_lat,r.lng restaurant_lng FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE d.id=ANY($1::text[]) ORDER BY d.id FOR SHARE OF d,r',
        [ids],
      );
      if (switching && rows[0]?.restaurant_id === restaurant)
        throw new CommerceError('invalid_edit', 'This dish is already at the current restaurant.');
      if (switching) restaurant = null;
      const lines = switching
        ? []
        : current.lines.filter((l: any) => action !== 'swap' || l.dish_id !== replace_dish_id);
      const retained = lines.filter((l: any) => !ids.includes(l.dish_id));
      if (retained.some((l: any) => !l.is_open || l.city !== p.city || !eligible(l, p, merged)))
        throw new CommerceError(
          'restriction',
          'An item conflicts with your diet, allergens, delivery city or ETA limit.',
        );
      let total = retained.reduce((sum: number, l: any) => sum + l.line_total, 0);
      const counts = requested.map((item) => {
        const d = rows.find((d) => d.id === item.dish_id);
        if (!d || !d.is_open || d.city !== p.city)
          throw new CommerceError('unavailable', 'Dish unavailable for your delivery city.');
        if (restaurant && restaurant !== d.restaurant_id)
          throw new CommerceError(
            'single_restaurant',
            'Only one restaurant is allowed per cart. No items were added.',
          );
        restaurant = d.restaurant_id;
        if (!eligible(d, p, merged))
          throw new CommerceError(
            'restriction',
            'An item conflicts with your diet, allergens, delivery city or ETA limit.',
          );
        const existing = lines.find((l: any) => l.dish_id === item.dish_id);
        const next = (item.quantity ?? 1) + (action === 'set' ? 0 : Number(existing?.quantity ?? 0));
        if (next > 20) throw new CommerceError('invalid_quantity', 'Quantity must not exceed 20.');
        total += next * d.price;
        return next;
      });
      const limit = Math.min(p.budget, merged.max_total ?? Infinity);
      if (total > limit)
        throw new CommerceError(
          'over_budget',
          `Cart would total ₹${total}, above your ₹${limit} limit. ${current.lines.length ? 'Your cart is unchanged. Choose “Review order” to see it again or reduce the quantity.' : 'Your cart is still empty. Try a cheaper dish or a smaller quantity.'}`,
        );
      // Delete only after validating every new line, under the same cart lock.
      if (switching) await tx.query('DELETE FROM cart_items WHERE cart_id=$1', [cart.id]);
      await tx.query(
        `INSERT INTO cart_items(cart_id,dish_id,quantity)
        SELECT $1, item.id, item.qty FROM unnest($2::text[], $3::smallint[]) AS item(id,qty)
        ON CONFLICT(cart_id,dish_id) DO UPDATE SET quantity=EXCLUDED.quantity`,
        [cart.id, ids, counts],
      );
    } else if (current.lines.length === 1) restaurant = null;
    await tx.query(
      `UPDATE carts SET restaurant_id=$1,constraints=$2,version=version+1,updated_at=now()
      WHERE id=$3`,
      [restaurant, restaurant ? merged : {}, cart.id],
    );
  });
  return viewCart(userId);
}
export async function clearCart(userId: string) {
  await transaction(async (c) => {
    const r = await c.query('SELECT id FROM carts WHERE user_id=$1 FOR UPDATE', [userId]);
    if (!r.rowCount) return;
    await c.query('DELETE FROM cart_items WHERE cart_id=$1', [r.rows[0].id]);
    await c.query(
      'UPDATE carts SET restaurant_id=NULL,constraints=DEFAULT,version=version+1,updated_at=now() WHERE id=$1',
      [r.rows[0].id],
    );
  });
  return viewCart(userId);
}
export async function preview(userId: string, extra: Limits = {}) {
  return transaction(async (tx) => {
    // Serialize against placement, then capture one consistent basket and profile.
    await tx.query('SELECT user_id FROM profiles WHERE user_id=$1 FOR SHARE', [userId]);
    await tx.query('SELECT id FROM carts WHERE user_id=$1 FOR UPDATE', [userId]);
    await tx.query('UPDATE order_confirmations SET used=true WHERE user_id=$1 AND used=false', [userId]);
    const p = await profile(userId, tx);
    const c = await getCart(userId, tx);
    const v = summarizeCart(c, p);
    if (!v.lines.length) throw new CommerceError('empty_cart', 'Add an eligible dish before previewing.');
    const limits = tighten(c.constraints, extra);
    const cap = Math.min(p.budget, limits.max_total ?? Infinity);
    if (v.total > cap)
      throw new CommerceError(
        'over_budget',
        `The cart is ₹${v.total}, above your ₹${cap} limit. Reduce the quantity or remove an item before reviewing.`,
      );
    for (const d of c.lines) {
      if (!d.is_open || d.city !== p.city || !eligible(d, p, limits))
        throw new CommerceError(
          'revalidation',
          'Cart no longer matches your profile or preferences. Please edit it.',
        );
    }
    // Keep a tightened preview limit through later edits and new previews.
    const updated = await tx.query(
      'UPDATE carts SET constraints=$1,version=version+1,updated_at=now() WHERE id=$2 AND constraints IS DISTINCT FROM $1::jsonb RETURNING version',
      [limits, c.id],
    );
    if (updated.rowCount) v.version = c.version = updated.rows[0].version;
    const id = randomUUID();
    const stage = v.total > 2000 ? 1 : 0;
    const snapshot = {
      ...v,
      constraints: limits,
      address: p.address,
      city: p.city,
      profile_version: p.version,
    };
    await tx.query(
      `INSERT INTO order_confirmations(id,user_id,cart_version,profile_version,snapshot,stage,expires_at)
      VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '5 minutes')`,
      [id, userId, c.version, p.version, JSON.stringify(snapshot), stage],
    );
    return {
      ...snapshot,
      confirmation_id: id,
      expires_in_seconds: 300,
      requires_extra_confirmation: stage > 0,
      confirmation_stage: stage,
    };
  });
}
export async function place(userId: string, id: string, secondApproval = false) {
  const result = await transaction(async (tx) => {
    await tx.query('SELECT user_id FROM profiles WHERE user_id=$1 FOR SHARE', [userId]);
    // Preview and placement take locks in the same order. A racing preview
    // must see the previous one before it supersedes it.
    const c = (await tx.query('SELECT * FROM carts WHERE user_id=$1 FOR UPDATE', [userId])).rows[0];
    const pr = (
      await tx.query('SELECT * FROM order_confirmations WHERE id=$1 AND user_id=$2 FOR UPDATE', [id, userId])
    ).rows[0];
    if (!pr || pr.used)
      throw new CommerceError('invalid_confirmation', 'Preview is invalid, expired, or already used.');
    const p = await profile(userId, tx);
    const snap = pr.snapshot;
    if (
      Number(c.version) !== Number(pr.cart_version) ||
      p.version !== Number(pr.profile_version) ||
      p.address !== snap.address ||
      p.city !== snap.city ||
      c.restaurant_id !== snap.restaurant_id
    )
      throw new CommerceError('stale_confirmation', 'Cart or profile changed. Create a new preview.');

    // Validate each quoted line even if two changes cancel out in the total.
    // Lock the catalogue rows until the pending review or order commits.
    const limits = tighten(c.constraints, snap.constraints ?? {});
    const items = await tx.query(
      `SELECT ci.quantity,d.id,d.name,d.price,d.allergens,d.veg_type,d.jain_friendly,d.prep_minutes,r.name restaurant_name,r.lat restaurant_lat,r.lng restaurant_lng,r.is_open,r.city,r.id restaurant_id
       FROM cart_items ci JOIN dishes d ON d.id=ci.dish_id JOIN restaurants r ON r.id=d.restaurant_id
       WHERE ci.cart_id=$1 FOR SHARE OF d,r`,
      [c.id],
    );
    let total = 0;
    for (const d of items.rows) {
      if (!d.is_open || d.city !== p.city || !eligible(d, p, limits))
        throw new CommerceError('revalidation', 'Availability, delivery city or restrictions changed.');
      const quote = snap.lines.find((line: { dish_id: string }) => line.dish_id === d.id);
      if (
        !quote ||
        quote.name !== d.name ||
        d.restaurant_id !== c.restaurant_id ||
        quote.price !== d.price ||
        quote.quantity !== d.quantity ||
        quote.line_total !== d.price * d.quantity
      )
        throw new CommerceError('stale_confirmation', 'An item changed. Please review the cart again.');
      total += Number(d.price) * Number(d.quantity);
    }
    if (
      !items.rows.length ||
      items.rows.length !== snap.lines.length ||
      total !== Number(snap.total) ||
      total > Math.min(p.budget, limits.max_total ?? Infinity)
    )
      throw new CommerceError(
        'stale_confirmation',
        'Cart amount or saved limit changed. Create a new preview.',
      );
    const consumed = await tx.query(
      'UPDATE order_confirmations SET used=true WHERE id=$1 AND user_id=$2 AND NOT used AND expires_at>clock_timestamp() RETURNING id',
      [id, userId],
    );
    if (!consumed.rowCount)
      throw new CommerceError('invalid_confirmation', 'Preview is invalid, expired, or already used.');
    if (Number(pr.stage) === 0 && secondApproval)
      throw new CommerceError('second_stage_unavailable', 'There is no second stage for this order.');
    if (Number(pr.stage) === 1) {
      if (secondApproval)
        throw new CommerceError(
          'second_stage_unavailable',
          'The first preview cannot approve the second stage.',
        );
      const snapshot = pr.snapshot,
        id2 = randomUUID();
      await tx.query(
        "INSERT INTO order_confirmations(id,user_id,cart_version,profile_version,snapshot,stage,expires_at) VALUES($1,$2,$3,$4,$5,2,clock_timestamp()+interval '5 minutes')",
        [id2, userId, c.version, p.version, JSON.stringify(snapshot)],
      );
      return {
        pending_second_confirmation: true,
        ...snapshot,
        confirmation_id: id2,
        confirmation_stage: 2,
        requires_extra_confirmation: true,
        expires_in_seconds: 300,
      };
    }
    if (Number(pr.stage) === 2 && !secondApproval)
      throw new CommerceError('second_approval_required', 'A separate second approval is required.');
    const orderId = `TG-${randomUUID().slice(0, 8).toUpperCase()}`;
    await tx.query(
      "INSERT INTO orders(id,user_id,restaurant_id,total,status,address_snapshot) VALUES($1,$2,$3,$4,'PLACED',$5)",
      [orderId, userId, c.restaurant_id, total, snap.address],
    );
    for (const d of items.rows) {
      await tx.query(
        'INSERT INTO order_items(order_id,dish_id,dish_name,unit_price,quantity,line_total) VALUES($1,$2,$3,$4,$5,$6)',
        [orderId, d.id, d.name, d.price, d.quantity, Number(d.price) * Number(d.quantity)],
      );
    }
    await tx.query("INSERT INTO order_status_history(order_id,status) VALUES($1,'PLACED')", [orderId]);
    await tx.query('DELETE FROM cart_items WHERE cart_id=$1', [c.id]);
    await tx.query('UPDATE carts SET restaurant_id=NULL,constraints=DEFAULT,version=version+1 WHERE id=$1', [
      c.id,
    ]);
    return { order_id: orderId, status: 'PLACED' };
  });
  if (result.order_id && process.env.NODE_ENV !== 'test') scheduleOrder(userId, result.order_id);
  return result;
}
export function allTools(userId: string) {
  return {
    search_restaurants: (a: any) => search(userId, a),
    get_menu: (a: any) => menu(userId, a.restaurant_id),
    add_to_cart: (a: any) => add(userId, a.dish_id, a.quantity ?? 1, a),
    view_cart: () => viewCart(userId),
    preview_order: (a: any = {}) => preview(userId, a.constraints),
    place_order: (a: any) => place(userId, a.confirmation_id, a.second_approval === true),
    track_order: (a: any) => track(userId, a.order_id),
    cancel_order: (a: any) => cancelOrder(userId, a.order_id),
  };
}
