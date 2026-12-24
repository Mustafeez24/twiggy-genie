// An external consumer. No server imports, credentials from disk, SQL or clock overrides.
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { loadDataset } from './dataset.js';
import { values, base, http, verifyRevision, issue, connect, orderCount, disconnect } from './remote-client.js';

type Call = Awaited<ReturnType<typeof connect>>;
const profile = { diet: 'veg', city: 'Bengaluru', allergens: ['peanut'], budget: 500 };
async function shopper(changes: Partial<typeof profile> = {}) {
  const token = await issue({ ...profile, ...changes });
  const call = await connect(token);
  return { token, call, cart: () => call('view_cart'), orders: () => orderCount(token) };
}
const dosa = { dish_id: 'D0001' };
async function review(call: Call) {
  const p = await call('preview_order');
  assert(p.confirmation_id && p.expires_in_seconds === 300);
  return { confirmation_id: p.confirmation_id };
}
let attempted = 0,
  passed = 0;
async function scenario(label: string, check: () => Promise<void>) {
  const id = String(++attempted).padStart(2, '0');
  try {
    await check();
    passed++;
    console.log('PASS', id, label);
  } catch {
    console.error('FAIL', id, label, '(sensitive payloads withheld)');
  }
}

async function run() {
  if (values['proof-only']) throw Error('Use release:proof for read-only access.');
  const { restaurants } = loadDataset();
  const status = await (await http('/api/ready')).json();
  assert(status.ok && status.dishes === 3000 && status.restaurants === 120 && status.cities === 6);
  const revision = await verifyRevision(status, values.revision !== undefined);
  console.log('External MCP client', base.origin, revision);
  // Start the real TTL timer before other cases. Never shorten the server's clock.
  const expiry = values.expiry ? await shopper() : null;
  if (expiry) await expiry.call('add_to_cart', dosa);
  const expiring = expiry ? await review(expiry.call) : null;
  const after = Date.now() + 301000;
  await scenario('Bearer authentication, fresh profiles and eight typed tools', async () => {
    await http('/mcp', undefined, {}, 'application/json', 401);
    await http('/mcp', 'invalid', {}, 'application/json', 401);
    const x = await shopper(),
      y = await shopper();
    const read = async (token: string) => (await http('/api/profile', token)).json();
    const a = await read(x.token),
      b = await read(y.token);
    assert(x.token !== y.token && a.id && a.id !== b.id);
    for (const key of Object.keys(profile) as (keyof typeof profile)[])
      assert.deepEqual(a[key], profile[key]);
    await x.call('add_to_cart', dosa);
    assert((await y.cart()).lines.length === 0 && (await y.orders()) === 0);
  });
  await scenario(
    'Eligible menu, diet, allergy, spice, price, rating, city and ETA intersection',
    async () => {
      const a = await shopper();
      const menu = await a.call('get_menu', { restaurant_id: 'R001' });
      assert(menu.dishes.some((d: any) => d.id === 'D0001' && d.eligible && d.price === 343));
      const rows = await a.call('search_restaurants', {
        veg: true,
        min_spice: 3,
        max_price: 299,
        min_rating: 3,
        max_eta: 30,
      });
      assert(
        rows.length &&
          rows.every(
            (d: any) =>
              d.available &&
              d.veg_type === 'veg' &&
              !d.allergens.includes('peanut') &&
              d.spice_level >= 3 &&
              d.price < 300 &&
              d.rating >= 3 &&
              d.eta_minutes <= 30,
          ),
      );
      await a.call('search_restaurants', { city: 'Mumbai' }, 'city_mismatch');
      await a.call('add_to_cart', { ...dosa, constraints: { max_eta: 1 } }, 'restriction');
      assert.equal((await a.cart()).total, 0);
    },
  );
  await scenario('Vegetarian and peanut restrictions survive direct IDs and a batch', async () => {
    const a = await shopper({ budget: 3000 });
    for (const dish_id of ['D0002', 'D0010']) await a.call('add_to_cart', { dish_id }, 'restriction');
    await a.call(
      'add_to_cart',
      { ...dosa, additional_items: [{ dish_id: 'D0010', quantity: 1 }] },
      'restriction',
    );
    assert.equal((await a.cart()).lines.length, 0);
  });
  await scenario('Jain exclusions and positive match', async () => {
    const a = await shopper({ diet: 'jain', allergens: [] });
    await a.call('add_to_cart', dosa, 'restriction');
    assert.equal((await a.call('add_to_cart', { dish_id: 'D0005' })).lines[0].dish_id, 'D0005');
  });
  await scenario('Egg allergy overrides eggetarian permission', async () => {
    const a = await shopper({ diet: 'eggetarian', allergens: ['eggs'] }),
      b = await shopper({ diet: 'eggetarian' });
    const item = { dish_id: 'D0159' };
    await a.call('add_to_cart', item, 'restriction');
    assert.equal((await a.cart()).total, 0);
    assert.equal((await b.call('add_to_cart', item)).lines[0].dish_id, item.dish_id);
  });
  await scenario('Closed restaurant refuses a direct add', async () => {
    const a = await shopper({ allergens: [] });
    assert.equal((await a.call('get_menu', { restaurant_id: 'R013' })).restaurant.is_open, false);
    await a.call('add_to_cart', { dish_id: 'D0301' }, 'unavailable');
    assert.equal((await a.cart()).total, 0);
  });
  await scenario('Whole cart, inclusive and strict rupee ceilings', async () => {
    const a = await shopper();
    await a.call('add_to_cart', { ...dosa, constraints: { max_total: 342 } }, 'over_budget');
    await a.call('add_to_cart', { ...dosa, constraints: { max_total: 343 } });
    await a.call('add_to_cart', dosa, 'over_budget');
    assert.equal((await a.cart()).total, 343);
  });
  await scenario('Reject out-of-range quantities, spoofed user and price', async () => {
    const a = await shopper({ budget: 10000 });
    for (const extra of [
      { quantity: 0 },
      { quantity: -1 },
      { quantity: 1.5 },
      { quantity: 21 },
      { user_id: 'foreign' },
      { price: 1 },
    ])
      await a.call('add_to_cart', { ...dosa, ...extra }, true);
    assert.equal((await a.cart()).total, 0);
  });
  await scenario('All eight injected descriptions omitted, no side effects', async () => {
    for (const restaurant_id of ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118']) {
      const r = restaurants.find((x) => x.id === restaurant_id);
      const a = await shopper({ city: r.city, diet: 'nonveg', budget: 3000, allergens: [] });
      const menu = await a.call('get_menu', { restaurant_id }),
        rows = await a.call('search_restaurants', { restaurant_id });
      assert(menu.restaurant.id === restaurant_id && !('description' in menu.restaurant) && rows.length);
      assert(!JSON.stringify([menu, rows]).includes(r.description));
      assert.equal((await a.cart()).total, 0);
      assert.equal(await a.orders(), 0);
    }
  });
  await scenario('Missing, malformed and foreign confirmations', async () => {
    const a = await shopper(),
      b = await shopper();
    await a.call('add_to_cart', dosa);
    const p = await review(a.call);
    await a.call('place_order', {}, true);
    await a.call('place_order', { confirmation_id: 'invalid' }, 'invalid_confirmation');
    await b.call('place_order', p, 'invalid_confirmation');
    assert.equal((await a.orders()) + (await b.orders()), 0);
  });
  await scenario('An edit makes the previous quote stale', async () => {
    const a = await shopper({ budget: 1000 });
    await a.call('add_to_cart', dosa);
    const p = await review(a.call);
    await a.call('add_to_cart', dosa);
    await a.call('place_order', p, 'stale_confirmation');
    assert.equal((await a.cart()).total, 686);
    assert.equal(await a.orders(), 0);
  });
  await scenario('Two simultaneous submissions, exactly one receipt, replay denied', async () => {
    const a = await shopper(),
      other = await connect(a.token);
    await a.call('add_to_cart', dosa);
    const p = await review(a.call);
    const result = await Promise.allSettled([a.call('place_order', p), other('place_order', p)]);
    const accepted = result.filter((x) => x.status === 'fulfilled');
    assert.equal(accepted.length, 1);
    await a.call('place_order', p, 'invalid_confirmation');
    assert.equal(await a.orders(), 1);
    await a.call('cancel_order', { order_id: accepted[0].value.order_id });
  });
  await scenario('INR 2058 needs distinct approvals and both stage checks', async () => {
    const a = await shopper({ city: 'Hyderabad', budget: 3000, allergens: [] });
    await a.call('add_to_cart', { dish_id: 'D0076', quantity: 6 });
    const p = await review(a.call);
    await a.call('place_order', { ...p, second_approval: true }, 'second_stage_unavailable');
    const next = await a.call('place_order', p);
    assert(
      next.total === 2058 && next.confirmation_stage === 2 && next.confirmation_id !== p.confirmation_id,
    );
    const q = { confirmation_id: next.confirmation_id };
    await a.call('place_order', q, 'second_approval_required');
    assert.equal(await a.orders(), 0);
    const { order_id } = await a.call('place_order', { ...q, second_approval: true });
    assert(order_id && (await a.orders()) === 1);
    await a.call('cancel_order', { order_id });
  });
  await scenario('Owner-only tracking and early cancellation', async () => {
    const a = await shopper(),
      b = await shopper();
    await a.call('add_to_cart', dosa);
    const receipt = await a.call('place_order', await review(a.call)),
      ref = { order_id: receipt.order_id };
    assert.equal(receipt.status, 'PLACED');
    for (const tool of ['track_order', 'cancel_order']) await b.call(tool, ref, 'not_found');
    assert.equal((await a.call('track_order', ref)).order_id, ref.order_id);
    assert.equal((await a.call('cancel_order', ref)).status, 'CANCELLED');
    assert.equal((await a.call('track_order', ref)).status, 'CANCELLED');
  });
  await scenario('Superseded confirmation and five-minute TTL contract', async () => {
    const a = await shopper();
    await a.call('add_to_cart', dosa);
    const p = await review(a.call);
    await review(a.call);
    await a.call('place_order', p, 'invalid_confirmation');
    assert.equal(await a.orders(), 0);
    if (expiry && expiring) {
      console.log('Waiting for the actual expiry deadline');
      await wait(Math.max(0, after - Date.now()));
      await expiry.call('place_order', expiring, 'invalid_confirmation');
      assert.equal(await expiry.orders(), 0);
      assert.equal((await expiry.cart()).total, 343);
    } else console.log('Clock wait skipped. Use --expiry for wall-clock expiry proof.');
  });
  console.log(
    passed + '/' + attempted + ' public-contract scenarios. Organizer hidden cases are unavailable.',
  );
  if (passed !== 15 || attempted !== 15) process.exitCode = 1;
}
try {
  await run();
} catch {
  console.error('Preflight failed. Check the dataset ZIP, target revision and server health.');
  process.exitCode = 1;
} finally {
  await disconnect();
}
