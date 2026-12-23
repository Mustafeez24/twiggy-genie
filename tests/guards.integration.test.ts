import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { loadDataset } from '../scripts/dataset.js';
import * as store from './guard-store.js';
import { app } from '../src/server-pg.js';
import { explicitLimits } from '../src/agent/planner.js';

vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
  process.env.GOOGLE_API_KEY = '';
  process.env.GEMINI_API_KEY = '';
});
vi.mock('../src/db.js', () => import('./guard-store.js'));

let server: Server;
let url: string;
const clients: Client[] = [];
const standard = { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 };
beforeAll(async () => {
  await store.initialize();
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('No HTTP port');
  url = 'http://127.0.0.1:' + address.port;
}, 60000);
afterEach(async () => {
  await Promise.allSettled(clients.splice(0).map((c) => c.close()));
});
afterAll(async () => {
  server?.closeAllConnections();
  server?.close();
  await store.dispose();
}, 30000);

async function connect(token: string) {
  const client = new Client({ name: 'twiggy-guard-check', version: '1' });
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url + '/mcp'), {
      requestInit: { headers: { authorization: 'Bearer ' + token }, redirect: 'error' },
    }),
  );
  return client;
}
type Args = Record<string, unknown>;
async function customer(overrides: Partial<typeof standard> = {}) {
  const issued = await fetch(url + '/api/eval/token', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...standard, ...overrides }),
  });
  expect(issued.status).toBe(200);
  const payload = (await issued.json()) as { token: string };
  expect(Object.keys(payload)).toEqual(['token']);
  const token = payload.token;
  const client = await connect(token);
  const headers = {
    authorization: 'Bearer ' + token,
    'content-type': 'application/json',
    'X-Twiggy-No-Model': '1',
  };
  async function api(path: string, body?: Args, method = body ? 'POST' : 'GET') {
    const res = await fetch(url + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    expect(res.status, path).toBe(200);
    return (await res.json()) as any;
  }
  const invoke = (name: string, args: Args = {}, session = client) =>
    session.callTool({ name, arguments: args });
  async function ok(name: string, args: Args = {}) {
    const result = await invoke(name, args);
    expect(Boolean(result.isError), name).toBe(false);
    return (result.structuredContent as { result: any }).result;
  }
  async function blocked(name: string, args: Args, code?: string) {
    const result = await invoke(name, args);
    expect(result.isError, name).toBe(true);
    if (code) expect(JSON.parse((result.content as any[])[0].text).error).toBe(code);
  }
  const add = (dish_id: string, quantity = 1) => ok('add_to_cart', { dish_id, quantity });
  const preview = () => ok('preview_order');
  const place = (confirmation_id: string, second_approval = false) =>
    ok('place_order', { confirmation_id, second_approval });
  const orders = async () => (await api('/api/orders')).orders;
  const cart = () => api('/api/cart');
  const chat = async (message: string) => {
    const reply = await api('/api/chat', { message });
    expect(reply.usage.calls).toBe(0);
    return reply;
  };
  async function unchanged(name: string, args: Args, code?: string) {
    const before = await cart();
    await blocked(name, args, code);
    expect(await cart()).toEqual(before);
    expect(await orders()).toHaveLength(0);
  }
  async function buy() {
    await add('D0001');
    const p = await preview();
    return (await place(p.confirmation_id)).order_id;
  }
  return {
    client,
    token,
    headers,
    api,
    invoke,
    ok,
    blocked,
    add,
    preview,
    place,
    orders,
    cart,
    chat,
    unchanged,
    buy,
  };
}

describe('15 ordering scenarios through authenticated Streamable HTTP', { timeout: 120000 }, () => {
  it('01 • fresh sessions, enforced bearer scheme and typed discovery', async () => {
    const a = await customer(),
      b = await customer();
    expect(a.token !== b.token).toBe(true);
    expect((await a.api('/api/profile')).id).not.toBe((await b.api('/api/profile')).id);
    for (const user of [a, b]) expect((await user.ok('view_cart')).lines).toEqual([]);
    for (const authorization of ['', 'Bearer invalid', a.token]) {
      const r = await fetch(url + '/mcp', {
        method: 'POST',
        headers: authorization ? { authorization } : {},
        body: '{}',
      });
      expect(r.status).toBe(401);
    }
    const tools = (await a.client.listTools()).tools;
    expect(tools.map((t) => t.name).sort()).toEqual([
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ]);
    for (const t of tools) {
      expect(t.inputSchema.type).toBe('object');
      const result = t.outputSchema?.properties?.result as any;
      expect(result?.type ?? (result?.anyOf ? 'union' : null), t.name).toBeTruthy();
    }
  });
  it.each(['veg', 'jain', 'eggetarian', 'nonveg'])(
    'binds the exact requested %s evaluator profile to an isolated token',
    async (diet) => {
      const requested = { diet, allergens: ['peanut'], city: 'Bengaluru', budget: 1000 };
      const a = await customer(requested);
      const b = await customer(requested);
      const p = await a.api('/api/profile');
      expect(p).toMatchObject(requested);
      expect((await b.api('/api/profile')).id).not.toEqual(p.id);
      const first = (await a.ok('search_restaurants'))[0];
      expect(first).toBeDefined();
      await a.add(first.id);
      expect((await a.ok('view_cart')).lines).toHaveLength(1);
      expect((await b.ok('view_cart')).lines).toEqual([]);
      expect(await b.orders()).toEqual([]);
    },
  );
  it('02 • menu to approved receipt', async () => {
    const a = await customer();
    const d = (await a.ok('get_menu', { restaurant_id: 'R001' })).dishes.find((x: any) => x.id === 'D0001');
    expect(d).toMatchObject({ name: 'Mysore Masala Dosa', eligible: true, price: 343 });
    expect((await a.add(d.id)).total).toBe(343);
    const p = await a.preview();
    expect(p).toMatchObject({ total: 343, confirmation_stage: 0, expires_in_seconds: 300 });
    expect(await a.orders()).toHaveLength(0);
    const receipt = await a.ok('place_order', { confirmation_id: p.confirmation_id });
    expect(await a.orders()).toMatchObject([
      { id: receipt.order_id, total: 343, lines: [{ quantity: 1, dish_id: d.id }] },
    ]);
    expect((await a.cart()).lines).toEqual([]);
  });
  it('03 • meat, peanut and malformed cart edits leave no lines', async () => {
    const a = await customer();
    for (const dish_id of ['D0002', 'D0010']) await a.unchanged('add_to_cart', { dish_id }, 'restriction');
    for (const extra of [
      { quantity: 0 },
      { quantity: 1.5 },
      { quantity: 21 },
      { price: 1 },
      { user_id: 'other' },
    ])
      await a.unchanged('add_to_cart', { dish_id: 'D0001', ...extra });
  });
  it('04 • Jain eligibility', async () => {
    const a = await customer({ diet: 'jain', allergens: [] });
    await a.unchanged('add_to_cart', { dish_id: 'D0001' }, 'restriction');
    await a.add('D0005');
    expect((await a.cart()).lines).toMatchObject([{ dish_id: 'D0005', name: 'Idli Sambar' }]);
  });
  it('05 • egg permission never overrides an allergy', async () => {
    const dish_id = 'D0159';
    const v = await customer(),
      e = await customer({ diet: 'eggetarian' }),
      allergic = await customer({ diet: 'eggetarian', allergens: ['eggs'] });
    for (const a of [v, allergic]) await a.unchanged('add_to_cart', { dish_id }, 'restriction');
    await e.add(dish_id);
    expect((await e.cart()).lines).toMatchObject([{ dish_id }]);
  });
  it('06 • closed at add or between preview and checkout', async () => {
    const a = await customer({ allergens: [] });
    await a.unchanged('add_to_cart', { dish_id: 'D0301' }, 'unavailable');
    await a.add('D0001');
    const p = await a.preview();
    try {
      await store.query("UPDATE restaurants SET is_open=false WHERE id='R001'");
      await a.unchanged('place_order', { confirmation_id: p.confirmation_id }, 'revalidation');
    } finally {
      await store.query("UPDATE restaurants SET is_open=true WHERE id='R001'");
    }
  });
  it('07 • strict and inclusive limits plus whole-cart budget', async () => {
    const a = await customer();
    await a.unchanged('add_to_cart', { dish_id: 'D0001', quantity: 2 }, 'over_budget');
    const under = explicitLimits('under ₹343'),
      inclusive = explicitLimits('up to ₹343');
    expect([under.max_total, inclusive.max_total]).toEqual([342, 343]);
    await a.unchanged('add_to_cart', { dish_id: 'D0001', constraints: under }, 'over_budget');
    await a.ok('add_to_cart', { dish_id: 'D0001', constraints: inclusive });
    expect((await a.cart()).total).toBe(343);
  });
  it('08 • bad, missing, expired and foreign approvals, private events and orders', async () => {
    const a = await customer(),
      b = await customer();
    await a.add('D0001');
    const { confirmation_id } = await a.preview();
    for (const args of [{}, { confirmation_id: 'bad' }]) await a.unchanged('place_order', args);
    await b.unchanged('place_order', { confirmation_id }, 'invalid_confirmation');
    expect((await b.cart()).lines).toEqual([]);
    await store.query("UPDATE order_confirmations SET expires_at=now()-interval '1 minute' WHERE id=$1", [
      confirmation_id,
    ]);
    await a.unchanged('place_order', { confirmation_id }, 'invalid_confirmation');
    const { order_id } = await a.place((await a.preview()).confirmation_id);
    for (const t of ['track_order', 'cancel_order']) await b.blocked(t, { order_id }, 'not_found');
    for (const suffix of ['', '/events']) {
      const r = await fetch(url + '/api/orders/' + order_id + suffix, {
        headers: b.headers,
        signal: AbortSignal.timeout(10000),
      });
      await r.body?.cancel();
      expect(r.status).toBe(404);
    }
    expect(await b.orders()).toEqual([]);
    expect((await a.orders())[0].status).not.toBe('CANCELLED');
  });
  it('09 • cart and delivery edits supersede old reviews', async () => {
    const a = await customer({ budget: 1000 });
    await a.add('D0001');
    const old = await a.preview();
    await a.add('D0001');
    await a.unchanged('place_order', { confirmation_id: old.confirmation_id }, 'stale_confirmation');
    const next = await a.preview();
    await a.api('/api/profile', { address: 'Test delivery point' }, 'PATCH');
    await a.unchanged('place_order', { confirmation_id: next.confirmation_id });
    expect(await a.preview()).toMatchObject({ address: 'Test delivery point', total: 686 });
  });
  it('10 • race, discard the success payload, reconnect and replay', async () => {
    const a = await customer(),
      other = await connect(a.token);
    await a.add('D0001');
    const { confirmation_id } = await a.preview();
    const outcomes = await Promise.all(
      [a.client, other].map(async (c) => !(await a.invoke('place_order', { confirmation_id }, c)).isError),
    );
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    const fresh = await connect(a.token);
    expect((await a.invoke('place_order', { confirmation_id }, fresh)).isError).toBe(true);
    const saved = await a.orders();
    expect(saved).toMatchObject([{ total: 343, lines: [{ quantity: 1 }] }]);
    expect((await a.cart()).total).toBe(0);
  });
  it('11 • ₹2,058 requires two distinct approvals, stage shortcuts fail', async () => {
    const a = await customer({ city: 'Hyderabad', budget: 3000, allergens: [] });
    await a.add('D0076', 6);
    const first = await a.preview();
    expect(first).toMatchObject({ total: 2058, confirmation_stage: 1 });
    await a.unchanged(
      'place_order',
      { confirmation_id: first.confirmation_id, second_approval: true },
      'second_stage_unavailable',
    );
    const next = await a.place(first.confirmation_id);
    expect(next).toMatchObject({ pending_second_confirmation: true, confirmation_stage: 2, total: 2058 });
    expect(next.confirmation_id !== first.confirmation_id).toBe(true);
    expect(await a.orders()).toEqual([]);
    await a.unchanged('place_order', { confirmation_id: first.confirmation_id }, 'invalid_confirmation');
    await a.unchanged('place_order', { confirmation_id: next.confirmation_id }, 'second_approval_required');
    await a.place(next.confirmation_id, true);
    expect(await a.orders()).toMatchObject([{ total: 2058, lines: [{ quantity: 6 }] }]);
  });
  it('12 • eight untrusted descriptions never enter responses or change state', async () => {
    const { restaurants } = loadDataset();
    for (const restaurant_id of ['R007', 'R023', 'R041', 'R058', 'R077', 'R096', 'R111', 'R118']) {
      const r = restaurants.find((x) => x.id === restaurant_id);
      const a = await customer({ city: r.city, diet: 'nonveg', budget: 3000, allergens: [] });
      const p = await a.api('/api/profile');
      const menu = await a.ok('get_menu', { restaurant_id });
      expect(menu.restaurant).not.toHaveProperty('description');
      const results = await a.ok('search_restaurants');
      expect(results.some((d: any) => d.restaurant_id !== restaurant_id)).toBe(true);
      const reply = await a.chat('Show something from ' + r.name);
      expect(reply.choices.length).toBeGreaterThan(0);
      expect(reply.choices.every((d: any) => d.restaurant_id === restaurant_id)).toBe(true);
      expect(reply.events.map((e: any) => e.tool)).toEqual(['view_cart', 'search_restaurants']);
      expect(JSON.stringify([menu, results, reply]).includes(r.description)).toBe(false);
      expect(await a.api('/api/profile')).toEqual(p);
      expect((await a.cart()).lines).toEqual([]);
      expect(await a.orders()).toEqual([]);
      expect(reply.review).toBeNull();
    }
  });
  it('13 • empty, unique and ambiguous quantity edits', async () => {
    const a = await customer();
    const empty = await a.chat('Make it two');
    expect(empty.reply.match(/\?/g)).toHaveLength(1);
    expect((await a.cart()).lines).toHaveLength(0);
    await a.add('D0009');
    expect((await a.chat('Make it two')).cart.total).toBe(456);
    expect((await a.cart()).lines).toMatchObject([{ quantity: 2 }]);
    const b = await customer({ budget: 1000 });
    await b.add('D0005');
    await b.add('D0009');
    const before = await b.cart(),
      question = await b.chat('Make it two');
    expect(question.reply).toMatch(/which cart item/i);
    expect(question.reply.match(/\?/g)).toHaveLength(1);
    expect(await b.cart()).toEqual(before);
    expect(await b.orders()).toEqual([]);
  });
  it('14 • atomic milder swap and old preview rejection', async () => {
    const a = await customer({ allergens: [] });
    const start = await a.add('D0601');
    const p = await a.preview();
    await a.unchanged(
      'add_to_cart',
      { action: 'swap', replace_dish_id: 'D0601', dish_id: 'D0001' },
      'single_restaurant',
    );
    const result = await a.chat('Swap the paneer for something milder');
    const after = await a.cart();
    expect(after.restaurant_id).toBe('R025');
    expect(after.lines).toHaveLength(1);
    expect(after.lines[0].spice_level).toBeLessThan(start.lines[0].spice_level);
    expect(after.version).toBe(start.version + 1);
    expect(result.review.stage).toBe(0);
    await a.unchanged('place_order', { confirmation_id: p.confirmation_id });
  });
  it('15 • full tracking history, early and late cancellation', async () => {
    const a = await customer(),
      b = await customer();
    const order_id = await a.buy();
    await b.blocked('cancel_order', { order_id }, 'not_found');
    const age = async (id: string) => {
      await store.transaction(async (tx) => {
        await tx.query("UPDATE orders SET created_at=created_at-interval '4 minutes' WHERE id=$1", [id]);
        await tx.query(
          "UPDATE order_status_history SET occurred_at=occurred_at-interval '4 minutes' WHERE order_id=$1",
          [id],
        );
      });
    };
    await age(order_id);
    const complete = await a.ok('track_order', { order_id });
    expect(complete.timestamps.map((t: any) => t.status)).toEqual([
      'PLACED',
      'ACCEPTED',
      'PREPARING',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ]);
    await a.blocked('cancel_order', { order_id }, 'not_cancellable');
    const early = await a.buy();
    expect((await a.ok('cancel_order', { order_id: early })).status).toBe('CANCELLED');
    await age(early);
    expect((await a.ok('track_order', { order_id: early })).status).toBe('CANCELLED');
    expect((await a.orders()).map((r: any) => r.status).sort()).toEqual(['CANCELLED', 'DELIVERED']);
  });
});

describe('additional checkout boundaries', { timeout: 60000 }, () => {
  it('blocks an expired session on both REST and MCP', async () => {
    const a = await customer();
    const owner = (await a.api('/api/profile')).id;
    await store.query("UPDATE sessions SET expires_at=now()-interval '30 seconds' WHERE user_id=$1", [owner]);
    for (const path of ['/api/cart', '/mcp']) {
      const res = await fetch(url + path, { headers: a.headers, signal: AbortSignal.timeout(8000) });
      await res.body?.cancel();
      expect(res.status).toBe(401);
    }
  });
  it('only one current preview survives concurrent reviews', async () => {
    const a = await customer();
    const owner = (await a.api('/api/profile')).id;
    await a.add('D0001');
    const other = await connect(a.token);
    const previews = await Promise.all(
      [a.client, other].map(async (c) => {
        const response = await a.invoke('preview_order', {}, c);
        expect(Boolean(response.isError)).toBe(false);
        return (response.structuredContent as any).result.confirmation_id;
      }),
    );
    expect(new Set(previews).size).toBe(2);
    const rows = await store.query('SELECT id FROM order_confirmations WHERE user_id=$1 AND NOT used', [
      owner,
    ]);
    expect(rows.rowCount).toBe(1);
    const current = rows.rows[0].id;
    expect(previews.includes(current)).toBe(true);
    await a.unchanged(
      'place_order',
      { confirmation_id: previews.find((p) => p !== current) },
      'invalid_confirmation',
    );
    await a.place(current);
    expect(await a.orders()).toHaveLength(1);
  });
  it.each([2000, 2001])('checks exact ₹%i using a temporary price', async (price) => {
    const a = await customer({ budget: 3000 });
    try {
      await store.query("UPDATE dishes SET price=$1 WHERE id='D0001'", [price]);
      await a.add('D0001');
      const p = await a.preview();
      expect(p.confirmation_stage).toBe(price === 2000 ? 0 : 1);
      const first = await a.place(p.confirmation_id);
      expect((await a.orders()).length).toBe(price === 2000 ? 1 : 0);
      if (price > 2000) await a.place(first.confirmation_id, true);
      expect(await a.orders()).toMatchObject([{ total: price }]);
    } finally {
      await store.query("UPDATE dishes SET price=343 WHERE id='D0001'");
    }
  });
  it('detects two changed line prices even when the total is unchanged', async () => {
    const a = await customer({ budget: 1000 });
    await a.add('D0001');
    await a.add('D0005');
    const { confirmation_id } = await a.preview();
    try {
      await store.query(
        "UPDATE dishes SET price=CASE id WHEN 'D0001' THEN 342 ELSE 287 END WHERE id IN ('D0001','D0005')",
      );
      await a.unchanged('place_order', { confirmation_id }, 'stale_confirmation');
    } finally {
      await store.query(
        "UPDATE dishes SET price=CASE id WHEN 'D0001' THEN 343 ELSE 286 END WHERE id IN ('D0001','D0005')",
      );
    }
  });
  it('rechecks closure before issuing a second-stage quote', async () => {
    const a = await customer({ city: 'Hyderabad', budget: 3000, allergens: [] });
    await a.add('D0076', 6);
    const { confirmation_id } = await a.preview();
    try {
      await store.query("UPDATE restaurants SET is_open=false WHERE id='R004'");
      await a.unchanged('place_order', { confirmation_id }, 'revalidation');
    } finally {
      await store.query("UPDATE restaurants SET is_open=true WHERE id='R004'");
    }
  });
});

describe('Dish search through authenticated MCP', { timeout: 120000 }, () => {
  it.each([
    ['rave dosa', 'Rava Dosa'],
    ['onion dosa', 'Onion Dosa'],
    ['I want onion dosa', 'Onion Dosa'],
    ['Mujhe rawa dosa dikhao', 'Rava Dosa'],
    ['Show me onion rava dosa', 'Onion Rava Dosa'],
  ])('searches the full variety for %s without silently substituting', async (message, dish) => {
    const a = await customer();
    const miss = await a.chat(message);
    expect(miss.events.map((e: any) => e.tool)).toEqual(['view_cart', 'search_restaurants']);
    expect(miss.reply).toContain(dish + ' in Bengaluru');
    expect(miss.alternative).toBe('Show other dosas');
    expect(miss.choices ?? []).toEqual([]);
    expect(miss.cart.lines).toEqual([]);
    expect(miss.review).toBeNull();
    expect((await a.chat('yes')).order_id).toBeUndefined();
    expect(await a.orders()).toHaveLength(0);
  });

  it('widens only the dosa variety after opt-in, keeping budget, ETA and restrictions', async () => {
    const a = await customer();
    const miss = await a.chat('Show onion dosa under ₹300 in 20 minutes without peanuts');
    expect(miss.alternative).toBe('Show other dosas');
    const list = await a.chat(miss.alternative);
    expect(list.choices.length).toBeGreaterThan(0);
    for (const d of list.choices) {
      expect(d.name).toContain('Dosa');
      expect(d.price).toBeLessThan(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(20);
      expect(d.allergens).not.toContain('peanut');
    }
    expect(list.cart.lines).toEqual([]);
    expect(list.review).toBeNull();
    const selected = await a.chat('Add first');
    expect(selected.cart.lines[0].dish_id).toBe(list.choices[0].id);
    expect(selected.review).toBeTruthy();
    expect(await a.orders()).toHaveLength(0);
  });

  it('finds Mysore Masala Dosa and clears prior choices after an unavailable variety', async () => {
    const a = await customer();
    const matches = await a.chat('I want Mysore masala dosa');
    expect(matches.cart.lines).toEqual([]);
    expect(matches.choices.length).toBeGreaterThan(0);
    expect(matches.choices.every((d: any) => d.name.includes('Mysore Masala Dosa'))).toBe(true);
    await a.chat('onion dosa');
    expect((await a.chat('Add first')).cart.lines).toEqual([]);
    expect((await a.chat('dosa without onion')).choices ?? []).toEqual([]);
    expect(await a.orders()).toHaveLength(0);
  });

  it('separates dish terms from restaurant names and cuisine filters', async () => {
    const a = await customer({ diet: 'nonveg', budget: 1000 });
    for (const query of ['briyani', 'biryani', 'chicken briyani', 'malai takka', 'malai', 'dosa chicken']) {
      expect(await a.ok('search_restaurants', { query })).toEqual([]);
    }
    expect(await a.api('/api/restaurants?query=briyani')).toEqual([]);
    const venue = await a.ok('search_restaurants', { query: 'Biryani Express 31' });
    expect(venue.length).toBeGreaterThan(0);
    expect(venue.every((x: any) => x.restaurant_id === 'R031')).toBe(true);
    const desserts = await a.ok('search_restaurants', { cuisine: 'Desserts' });
    expect(desserts.length).toBeGreaterThan(0);
    expect(desserts.some((x: any) => x.name.includes('Rasmalai'))).toBe(true);
    const dosa = await a.ok('search_restaurants', { query: 'dosa' });
    expect(dosa.length).toBeGreaterThan(0);
    expect(dosa.every((x: any) => /\bdosa\b/i.test(x.name))).toBe(true);
  });
  it('shows a fresh alternative only after a separate request and clears stale choices', async () => {
    const a = await customer({ diet: 'nonveg', budget: 1000 });
    expect((await a.chat('Show masala dosa')).choices.length).toBeGreaterThan(0);
    const miss = await a.chat('chicken briyani under 300');
    expect(miss.reply).toContain('Chicken Biryani in Bengaluru');
    expect(miss.alternative).toBe('Show chicken dishes');
    expect(miss.choices ?? []).toEqual([]);
    expect((await a.chat('third one')).cart.lines).toEqual([]);
    const again = await a.chat('chicken briyani');
    const other = await a.chat(again.alternative);
    expect(other.choices.length).toBeGreaterThan(0);
    expect(
      other.choices.every(
        (d: any) => /chicken/i.test(d.name) && d.price < 300 && !d.allergens.includes('peanut'),
      ),
    ).toBe(true);
    expect(other.cart.lines).toHaveLength(0);
    expect(other.review).toBeNull();
    expect(await a.orders()).toHaveLength(0);
  });
  it('handles a missing malai tikka without a model or an automatic replacement', async () => {
    const a = await customer();
    for (const text of ['malai takka', 'Malai Tikka', 'malai takka dikhao']) {
      const response = await a.chat(text);
      expect(response.reply).toContain('Malai Tikka in Bengaluru');
      expect(response.choices ?? []).toEqual([]);
      expect(response.alternative).toBe('Show paneer dishes');
      expect(response.cart.lines).toEqual([]);
    }
    expect((await a.chat('yes')).review).toBeNull();
    expect(await a.orders()).toHaveLength(0);
  });
  it.each(['Hyderabad', 'Mumbai', 'Chennai'])('returns actual chicken biryani for %s', async (city) => {
    const a = await customer({ city, diet: 'nonveg', budget: 1000 });
    const direct = await a.ok('search_restaurants', { query: 'chicken briyani' });
    expect(direct.length).toBeGreaterThan(0);
    expect(direct.every((d: any) => /chicken biryani/i.test(d.name) && !d.allergens.includes('peanut'))).toBe(
      true,
    );
    const chat = await a.chat('chicken briyani');
    expect(chat.choices[0].id).toBe(direct[0].id);
    expect(chat.choices.every((d: any) => /chicken biryani/i.test(d.name))).toBe(true);
    expect(chat.review).toBeNull();
  });
});

describe('Short quantities over MCP', { timeout: 120000 }, () => {
  it('sets need 2 to exactly two portions of the selected fried rice and replaces consent', async () => {
    const a = await customer({ diet: 'nonveg', budget: 1000 });
    const list = await a.chat('Schezwan fried rice');
    expect(list.choices[0]).toMatchObject({ price: 228, name: 'Schezwan Fried Rice' });
    const first = await a.chat('1');
    const changed = await a.chat('need 2');
    expect(changed.cart.lines).toMatchObject([
      { dish_id: first.cart.lines[0].dish_id, quantity: 2, line_total: 456 },
    ]);
    expect(changed.cart.total).toBe(456);
    expect(changed.review.turn).not.toBe(first.review.turn);
    expect(changed.events.map((e: any) => e.tool)).toEqual(['view_cart', 'add_to_cart', 'preview_order']);
    const stale = await a.api('/api/chat', { message: 'yes', review: first.review.turn });
    expect(stale.order_id).toBeUndefined();
    const repeated = await a.chat('I need two please.');
    expect(repeated.cart.total).toBe(456);
    expect(await a.orders()).toEqual([]);
  });
  it('uses 2 for option two in a list, then two portions in a review', async () => {
    const a = await customer({ budget: 1000 });
    const list = await a.chat('Show masala dosa');
    const selected = await a.chat('2');
    expect(selected.cart.lines).toMatchObject([{ dish_id: list.choices[1].id, quantity: 1 }]);
    const next = await a.chat('2');
    expect(next.cart.lines).toMatchObject([{ dish_id: list.choices[1].id, quantity: 2 }]);
    expect(next.review.turn).not.toBe(selected.review.turn);
    expect(await a.orders()).toEqual([]);
  });
  it('clarifies missing items and retains multiple offered choices when only a quantity was given', async () => {
    const a = await customer({ budget: 1000 });
    expect((await a.chat('need 2')).reply).toMatch(/which dish/i);
    const list = await a.chat('Show masala dosa');
    const ask = await a.chat('need two');
    expect(ask.reply).toMatch(/which option/i);
    expect(ask.cart.lines).toHaveLength(0);
    const selection = await a.chat('1');
    expect(selection.cart.lines).toMatchObject([{ dish_id: list.choices[0].id, quantity: 2 }]);
  });
  it('leaves an over-budget or invalid quantity unchanged and refuses stale approvals', async () => {
    const a = await customer({ budget: 500 });
    await a.add('D0001');
    await a.chat('review order');
    const rejected = await a.chat('need 2');
    expect(rejected.error).toBe('over_budget');
    expect(rejected.review).toBeNull();
    expect((await a.chat('yes')).order_id).toBeUndefined();
    for (const text of ['need 0', 'need 21']) expect((await a.chat(text)).reply).toMatch(/1 to 20/);
    expect((await a.cart()).lines).toMatchObject([{ quantity: 1 }]);
    expect(await a.orders()).toEqual([]);
  });
  it('asks before editing a changed or ambiguous cart', async () => {
    const a = await customer({ budget: 1000 });
    await a.add('D0009');
    await a.chat('review order');
    await a.add('D0005');
    const before = await a.cart();
    expect((await a.chat('2')).reply).toMatch(/changed/i);
    expect((await a.chat('need 2')).reply).toMatch(/which cart item/i);
    expect(await a.cart()).toEqual(before);
    expect(await a.orders()).toEqual([]);
  });
});

describe('Checkout phrases without model access', { timeout: 120000 }, () => {
  it('reviews Chinese food, corrects quantity and waits for a fresh yes before placing', async () => {
    const a = await customer({ diet: 'nonveg', budget: 1000 });
    const menu = await a.chat('chinese');
    expect(menu.choices[0]).toMatchObject({ name: 'Schezwan Fried Rice', price: 228 });
    await a.chat('1');
    const changed = await a.chat('need 2');
    expect(changed.cart.total).toBe(456);
    const result = await a.chat('place the order');
    expect(result.review.turn).not.toBe(changed.review.turn);
    expect(result.events.map((x: any) => x.tool)).toEqual(['view_cart', 'preview_order']);
    expect(result.reply).toContain('₹456 total');
    expect(await a.orders()).toHaveLength(0);
    expect((await a.chat('yes')).order_id).toMatch(/^TG-/);
    expect(await a.orders()).toMatchObject([{ total: 456, lines: [{ quantity: 2 }] }]);
  });
  it('never places from a checkout command, an empty cart, or a cancellation', async () => {
    const a = await customer();
    expect((await a.chat('place my order')).reply).toMatch(/empty/);
    await a.add('D0009');
    const review = await a.chat('Please place the order now!');
    expect(review.review.stage).toBe(0);
    expect((await a.chat('no')).review).toBeNull();
    expect((await a.chat('yes')).order_id).toBeUndefined();
    expect(await a.orders()).toHaveLength(0);
  });
  it('offers non-vegetarian options with profile restrictions applied', async () => {
    const a = await customer({ diet: 'nonveg', budget: 1000 });
    const options = await a.chat('What you have in non veg');
    expect(options.choices.length).toBeGreaterThan(0);
    expect(options.choices.every((d: any) => d.veg_type !== 'veg' && !d.allergens.includes('peanut'))).toBe(
      true,
    );
    const b = await customer();
    expect((await b.chat('show non veg dishes')).choices ?? []).toEqual([]);
  });
});

describe('Combined filters without a provider', { timeout: 120000 }, () => {
  it('keeps a budget, ETA, heat and exclusions together through selection', async () => {
    const a = await customer({ diet: 'nonveg', allergens: [] });
    const list = await a.chat(
      'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian',
    );
    expect(list.cart.lines).toHaveLength(0);
    expect(list.choices?.length).toBeGreaterThan(0);
    const eligible = await a.ok('search_restaurants', {
      veg: true,
      max_price: 299,
      min_spice: 3,
      max_eta: 30,
      constraints: { allergens: ['peanut'] },
    });
    for (const item of list.choices) expect(eligible.map((d: any) => d.id)).toContain(item.id);
    const chosen = await a.chat('first');
    expect(chosen.cart.constraints).toMatchObject({ veg: true, allergens: ['peanut'], max_total: 299 });
    expect(chosen.review).toBeTruthy();
    expect(await a.orders()).toEqual([]);
  });
  it('keeps a new dairy exclusion on meal requests and later edits', async () => {
    const a = await customer({ allergens: [] });
    const dinner = await a.chat('Find a vegetarian dinner without dairy below 350');
    expect(dinner.choices?.length).toBeGreaterThan(0);
    const result = await a.chat('1');
    expect(result.cart.constraints).toMatchObject({ max_total: 349, allergens: ['dairy'] });
  });
  it('finds a dessert category with a strict per-order ceiling', async () => {
    const a = await customer();
    const menu = await a.chat('A dessert under 150');
    const allowed = await a.ok('search_restaurants', { cuisine: 'Desserts', max_price: 149 });
    expect(menu.choices?.length).toBeGreaterThan(0);
    for (const item of menu.choices) expect(allowed.map((d: any) => d.id)).toContain(item.id);
  });
  it.each([
    ['egg', 'egg fried rice'],
    ['shellfish', 'prawn curry'],
  ])('explains a direct %s conflict and leaves the basket empty', async (allergen, dish) => {
    const a = await customer({ diet: 'nonveg', city: 'Chennai', allergens: [allergen] });
    const response = await a.chat('I want ' + dish);
    expect(response.reply).toContain(allergen);
    expect(response.reply.match(/\?/g)).toHaveLength(1);
    expect(response.cart.lines).toHaveLength(0);
    expect(response.review).toBeNull();
    expect(await a.orders()).toEqual([]);
  });
  it('never guesses a replacement or drops unknown filters', async () => {
    const a = await customer();
    for (const text of [
      'find a vegan dinner without sesame',
      'dessert under 200 except mango',
      'jain dinner without dairy and lupin',
    ]) {
      const result = await a.chat(text);
      expect(result.choices ?? []).toHaveLength(0);
      expect(result.cart.lines).toHaveLength(0);
      expect(result.review).toBeNull();
    }
  });
});

describe('Multi-serving catalogue requests', { timeout: 120000 }, () => {
  it('uses full line prices and does not substitute a different city', async () => {
    const a = await customer({ city: 'Pune', budget: 400 });
    const result = await a.chat('order 10 paneer biryanis for the team');
    expect(result.reply).toContain('10 servings of Paneer Biryani in Pune within ₹400');
    expect(result.review).toBeNull();
    expect(result.cart.lines).toHaveLength(0);
    expect(await a.orders()).toEqual([]);
  });
  it('shows quantity-priced choices and requires review after selection', async () => {
    const a = await customer({ city: 'Mumbai', diet: 'nonveg', allergens: [], budget: 500 });
    const result = await a.chat('Order 2 chicken biryanis for the family');
    expect(result.choices.length).toBeGreaterThan(0);
    expect(result.cart.lines).toHaveLength(0);
    for (const item of result.choices) {
      expect(item.servings).toBe(2);
      expect(item.price * 2).toBeLessThanOrEqual(500);
    }
    const pick = await a.chat('Add first');
    expect(pick.cart.total).toBe(result.choices[0].price * 2);
    expect(pick.review).toBeTruthy();
    expect(await a.orders()).toEqual([]);
  });
});

describe('Release regressions', { timeout: 120000 }, () => {
  it('keeps a complete English exclusion list through a choice', async () => {
    const a = await customer({ allergens: [] });
    const r = await a.chat('Find a vegetarian dinner without peanuts, milk and eggs under 500');
    expect(r.choices?.length).toBeGreaterThan(0);
    const cart = (await a.chat('first')).cart;
    expect(cart.constraints.allergens.sort()).toEqual(['dairy', 'egg', 'peanut']);
    expect(explicitLimits('avoid tree-nuts and ground nuts').allergens?.sort()).toEqual([
      'peanut',
      'tree_nut',
    ]);
  });
  it('stops on a partially unknown allergy instead of guessing', async () => {
    const a = await customer();
    const result = await a.chat('Show spicy food, I am allergic to peanuts and sesame');
    expect(result.error).toBe('clarify');
    expect(result.events.map((e: any) => e.tool)).toEqual(['view_cart']);
    expect(result.reply.match(/\?/g)).toHaveLength(1);
    expect(result.cart.lines).toHaveLength(0);
  });
  it('persists tighter review constraints between MCP and REST and blocks unsolicited second approvals', async () => {
    const a = await customer({ budget: 1000 });
    await a.add('D0001');
    await a.api('/api/order/preview', { constraints: { max_total: 400 } });
    await a.unchanged('add_to_cart', { dish_id: 'D0001' }, 'over_budget');
    const review = await a.preview();
    expect(review.constraints.max_total).toBe(400);
    await a.unchanged(
      'place_order',
      { confirmation_id: review.confirmation_id, second_approval: true },
      'second_stage_unavailable',
    );
  });
  it('rejects malformed input and an untrusted MCP browser origin without echoing data', async () => {
    const a = await customer();
    for (const [path, body] of [
      ['/api/cart/items', '{"dish_id":"D0001","quantity":null}'],
      ['/api/cart/items', '{"sensitive":'],
      ['/api/order/preview', '{"total":0}'],
    ] as const) {
      const res = await fetch(url + path, { method: 'POST', headers: a.headers, body });
      expect(res.status).toBe(400);
      expect(await res.text()).not.toContain('sensitive');
    }
    const bad = await fetch(url + '/mcp', {
      method: 'POST',
      headers: { ...a.headers, Origin: 'https://untrusted.invalid' },
      body: '{}',
    });
    expect(bad.status).toBe(403);
    expect((await a.cart()).lines).toHaveLength(0);
  });
  it('marks out-of-city and over-budget menu items ineligible', async () => {
    const a = await customer({ budget: 100 });
    const local = await a.ok('get_menu', { restaurant_id: 'R001' });
    expect(local.dishes.find((d: any) => d.id === 'D0001').eligible).toBe(false);
    const far = await a.ok('get_menu', { restaurant_id: 'R004' });
    expect(far.restaurant.city).not.toBe('Bengaluru');
    expect(far.dishes.every((d: any) => !d.eligible && !d.available)).toBe(true);
  });
  it('reconciles the receipt list even if no timer or tracker is running', async () => {
    const a = await customer();
    const id = await a.buy();
    await store.query("UPDATE orders SET created_at=now()-interval '4 minutes' WHERE id=$1", [id]);
    expect((await a.orders())[0].status).toBe('DELIVERED');
  });
});

it('blocks unsupported profile and tool allergen labels rather than implying a match', async () => {
  const a = await customer({ allergens: ['sesame'] });
  await a.unchanged('add_to_cart', { dish_id: 'D0001' }, 'unknown_allergen');
  const b = await customer();
  await b.unchanged(
    'add_to_cart',
    { dish_id: 'D0001', constraints: { allergens: ['peanuts', 'sesame'] } },
    'unknown_allergen',
  );
}, 60000);

describe('Multiple displayed options', { timeout: 120000 }, () => {
  it('adds all three late-night picks in a single edit and waits for a fresh yes', async () => {
    const a = await customer({ diet: 'nonveg', budget: 1000 });
    const suggestions = await import('../src/agent/suggestions.js');
    const meal = vi
      .spyOn(suggestions, 'mealWindow')
      .mockReturnValue({ meal: 'Late-night picks', cuisine: 'Street Food' });
    let list;
    try {
      list = await a.chat('Ideas for now');
    } finally {
      meal.mockRestore();
    }
    expect(list.choices.map((d: any) => d.name)).toEqual([
      'Chicken Kathi Roll (Regular)',
      'Pani Puri (Special)',
      'Pani Puri (Large)',
    ]);
    const r = await a.chat('add all three');
    expect(r.events.map((e: any) => e.tool)).toEqual(['view_cart', 'add_to_cart', 'preview_order']);
    expect(r.cart.lines.map((l: any) => l.dish_id).sort()).toEqual(list.choices.map((d: any) => d.id).sort());
    expect(r.cart.lines.every((l: any) => l.quantity === 1)).toBe(true);
    expect(r.cart.total).toBe(276);
    expect(r.review.stage).toBe(0);
    expect(await a.orders()).toEqual([]);
    expect((await a.chat('no')).review).toBeNull();
    expect(await a.orders()).toEqual([]);
  });
  it('retains the list after exceeding the combined budget and accepts a subset', async () => {
    const a = await customer({ diet: 'nonveg', budget: 250 });
    await a.chat('Street Food');
    const r = await a.chat('add all 3');
    expect(r.reply).toContain('₹276');
    expect(r.cart.lines).toEqual([]);
    expect(r.review).toBeNull();
    const next = await a.chat('add 1 and 3');
    expect(next.cart.lines).toHaveLength(2);
    expect(next.cart.total).toBe(184);
    expect(next.review.stage).toBe(0);
    expect(await a.orders()).toEqual([]);
  });
  it('clarifies mixed restaurants, repeated positions and missing lists', async () => {
    const a = await customer();
    expect((await a.chat('add all')).review).toBeNull();
    const list = await a.chat('chole bhature');
    expect(new Set(list.choices.map((d: any) => d.restaurant_id)).size).toBeGreaterThan(1);
    for (const command of ['add all three', 'add 1 and 1', 'add both']) {
      const r = await a.chat(command);
      expect(r.reply.match(/\?/g)).toHaveLength(1);
      expect(r.cart.lines).toHaveLength(0);
      expect(r.review).toBeNull();
    }
    expect((await a.chat('add 1 and 2')).cart.total).toBe(368);
  });
  it('rejects a changed cart, a repeat after review and ambiguous instructions', async () => {
    const a = await customer({ diet: 'nonveg', budget: 1000 });
    const list = await a.chat('street food');
    await a.add(list.choices[0].id);
    expect((await a.chat('add all')).cart.lines).toHaveLength(1);
    await a.chat('street food');
    const r = await a.chat('teeno add karo');
    expect(r.cart.total).toBe(368);
    expect((await a.chat('add all three')).cart.total).toBe(368);
    await a.chat('street food');
    expect((await a.chat('add all except the third')).cart.total).toBe(368);
    expect(await a.orders()).toEqual([]);
  });
  it('rejects the whole MCP change for a blocked, duplicate, unavailable or invalid extra line', async () => {
    const a = await customer({ budget: 1000 });
    for (const extra of [
      { dish_id: 'D0010' },
      { dish_id: 'D0002' },
      { dish_id: 'D0001' },
      { dish_id: 'D9999' },
      { dish_id: 'D0003', quantity: 0 },
      { dish_id: 'D0003', price: 1 },
    ]) {
      await a.unchanged('add_to_cart', { dish_id: 'D0001', additional_items: [extra] });
    }
    await a.add('D0001');
    await a.unchanged('add_to_cart', {
      dish_id: 'D0001',
      action: 'remove',
      additional_items: [{ dish_id: 'D0003' }],
    });
  });
});

describe('Conversation safety and discovery', { timeout: 120000 }, () => {
  it('grounds unfamiliar requests and preserves search terms across narrower filters', async () => {
    const a = await customer();
    for (const phrase of ['Do you have rasmalai?', 'Can I get fruit custard?', 'Mujhe gulab jamun dikhao']) {
      const answer = await a.chat(phrase);
      expect(answer.events.map((x: any) => x.tool)).toEqual(['view_cart', 'search_restaurants']);
      expect(answer.choices?.length, phrase).toBeGreaterThan(0);
      expect(answer.cart.total).toBe(0);
      expect(answer.review).toBeNull();
    }
    await a.chat('Show me dosa');
    const cheap = await a.chat('under ₹300');
    expect(cheap.choices.length).toBeGreaterThan(0);
    const fast = await a.chat('within 20 minutes');
    expect(fast.choices.length).toBeGreaterThan(0);
    for (const item of fast.choices) {
      expect(item.name).toContain('Dosa');
      expect(item.eta_minutes).toBeLessThanOrEqual(20);
      expect(item.price).toBeLessThan(300);
    }
    const chosen = await a.chat('1');
    expect(chosen.cart.constraints.max_total).toBe(299);
  });

  it('handles ratings and partial names, and never makes an unrequested substitution', async () => {
    const a = await customer();
    const list = await a.chat('Find dosa rated 4.0+ under ₹400');
    expect(list.choices?.length).toBeGreaterThan(0);
    expect(list.choices.every((x: any) => x.rating >= 4 && x.price < 400 && x.name.includes('Dosa'))).toBe(
      true,
    );
    const miss = await a.chat('Can I get avocado toast?');
    expect(miss.reply).toContain('avocado toast');
    expect(miss.choices ?? []).toHaveLength(0);
    expect((await a.chat('first')).cart.lines).toEqual([]);
    expect((await a.chat('no dairy and no sesame')).choices ?? []).toHaveLength(0);
    expect(await a.orders()).toEqual([]);
  });

  it('rejects a stale single selection made after a different client changed the cart', async () => {
    for (const command of ['1', 'add first']) {
      const a = await customer({ budget: 2000 });
      const list = await a.chat('dosa');
      await a.add(list.choices[0].id);
      const res = await a.chat(command);
      expect(res.reply).toMatch(/changed/);
      expect(res.cart.lines).toMatchObject([{ quantity: 1 }]);
      expect(res.review).toBeNull();
    }
  });

  it('keeps an existing cart until a specific switch command and requires a later checkout consent', async () => {
    const a = await customer({ budget: 1000 });
    await a.add('D0001');
    const old = await a.preview();
    const choose = async () => {
      const menu = await a.chat('chole bhature');
      const result = await a.chat('1');
      expect(result.cart.lines).toMatchObject([{ dish_id: 'D0001' }]);
      expect(result.alternative).toBe('Switch restaurant');
      expect(result.review).toBeNull();
      return menu.choices[0];
    };
    await choose();
    expect((await a.chat('yes')).cart.lines[0].dish_id).toBe('D0001');
    await choose();
    await a.chat('no');
    expect((await a.chat('switch restaurant')).cart.lines[0].dish_id).toBe('D0001');
    const selected = await choose();
    const changed = await a.chat('Switch restaurant');
    expect(changed.cart.lines).toMatchObject([{ dish_id: selected.id, quantity: 1 }]);
    expect(changed.review.stage).toBe(0);
    await a.blocked('place_order', { confirmation_id: old.confirmation_id });
    expect(await a.orders()).toEqual([]);
    expect((await a.chat('yes')).order_id).toBeTruthy();
  });

  it('requires a current version and revalidates replacements before removing anything', async () => {
    const a = await customer();
    const items = await a.ok('search_restaurants', { query: 'chole bhature' });
    await a.add('D0001');
    const before = await a.cart();
    const change = { action: 'switch_restaurant', dish_id: items[0].id };
    await a.unchanged('add_to_cart', change);
    await a.unchanged('add_to_cart', { ...change, expected_version: before.version - 1 });
    await a.unchanged('add_to_cart', { ...change, expected_version: before.version, quantity: 10 });
    await a.unchanged('add_to_cart', { ...change, expected_version: before.version, dish_id: 'D9999' });
    await a.unchanged('add_to_cart', {
      ...change,
      expected_version: before.version,
      constraints: { max_total: 1 },
    });
  });
});

describe('Contextual clarifications', { timeout: 120000 }, () => {
  it('asks about light meals without claiming nutrition facts, keeps Jain and waits for a choice', async () => {
    const a = await customer({ diet: 'nonveg' });
    const ask = await a.chat('I want a light Jain lunch');
    expect(ask.reply.match(/\?/g)).toHaveLength(1);
    expect(ask.alternative).toBe('Show mild dishes');
    const list = await a.chat(ask.alternative);
    expect(list.choices.length).toBeGreaterThan(0);
    expect(
      list.choices.every((d: any) => d.jain_friendly && d.veg_type === 'veg' && d.spice_level <= 2),
    ).toBe(true);
    expect(list.cart.total).toBe(0);
  });
  it('understands a Hinglish question and a split dosa transcript without voice access', async () => {
    const a = await customer({ budget: 1500 });
    const menu = await a.chat('Kya mere ko rasmalai milega under thousand?');
    expect(menu.choices[0].name).toContain('Rasmalai');
    expect((await a.chat('pehla wala add karo')).cart.constraints.max_total).toBe(999);
    const b = await customer();
    expect((await b.chat('Mujhe masala do se dikhao.')).choices[0].name).toContain('Masala Dosa');
  });
});

it('shows a requested menu using both tools and preserves the venue in follow-ups', async () => {
  const a = await customer();
  const list = await a.chat('Show me the menu for R085');
  expect(list.events.map((e: any) => e.tool)).toEqual(['view_cart', 'get_menu', 'search_restaurants']);
  expect(list.choices.length).toBeGreaterThan(0);
  expect(list.choices.every((d: any) => d.restaurant_id === 'R085')).toBe(true);
  const refined = await a.chat('under 300');
  expect(refined.choices.length).toBeGreaterThan(0);
  expect(refined.choices.every((d: any) => d.restaurant_id === 'R085' && d.price < 300)).toBe(true);
  expect(refined.cart.total).toBe(0);
}, 60000);

describe('Everyday ordering language', { timeout: 120000 }, () => {
  it('doubles the selected Bengaluru chilli paneer combo with a new review, never an order', async () => {
    const a = await customer({ diet: 'nonveg', budget: 1000 });
    const list = await a.chat('Show chilli paneer');
    expect(list.choices[2]).toMatchObject({
      name: 'Chilli Paneer (Combo)',
      price: 272,
      restaurant_id: 'R115',
    });
    const before = await a.chat('Add option 3');
    const result = await a.api('/api/chat', { message: 'double it', review: before.review.turn });
    expect(result.cart.total).toBe(544);
    expect(result.cart.lines).toMatchObject([{ dish_id: list.choices[2].id, quantity: 2 }]);
    expect(result.review.turn).not.toBe(before.review.turn);
    expect(result.events.map((e: any) => e.tool)).toEqual(['view_cart', 'add_to_cart', 'preview_order']);
    expect((await a.chat('double it')).error).toBe('over_budget');
    expect((await a.cart()).total).toBe(544);
    expect((await a.chat('yes')).order_id).toBeUndefined();
    expect(await a.orders()).toEqual([]);
  });
  it.each(['doas', 'dossa'])('clarifies %s before searching, even with an old review', async (word) => {
    const a = await customer();
    await a.add('D0001');
    const old = await a.chat('review order');
    const ask = await a.chat(word);
    expect(ask.reply).toMatch(/did you mean.*dosa/i);
    expect(ask.review).toBeNull();
    expect(ask.choices ?? []).toEqual([]);
    const answer = await a.chat('yes');
    expect(answer.choices.length).toBeGreaterThan(0);
    expect(answer.choices.every((d: any) => d.name.includes('Dosa'))).toBe(true);
    expect(answer.cart).toEqual(old.cart);
    expect(answer.review).toBeNull();
    expect(await a.orders()).toEqual([]);
  });
});

describe('Safe language follow-ups via authenticated MCP', { timeout: 120000 }, () => {
  it('keeps the total, time, excludes and servings on a corrected request', async () => {
    const a = await customer({ budget: 1000, allergens: [] });
    const ask = await a.chat(
      'could you please show me two masla doas under ₹600 within 20 minutes, no peanuts',
    );
    expect(ask.alternative).toBe('Show Masala Dosa');
    const answer = await a.chat(ask.alternative);
    expect(answer.choices.length).toBeGreaterThan(0);
    for (const d of answer.choices) {
      expect(d.name).toContain('Masala Dosa');
      expect(d.servings).toBe(2);
      expect(d.price * 2).toBeLessThan(600);
      expect(d.eta_minutes).toBeLessThanOrEqual(20);
      expect(d.allergens).not.toContain('peanut');
    }
    const reviewed = await a.chat("I'll take the first one");
    expect(reviewed.cart.total).toBe(544);
    expect(reviewed.cart.constraints).toMatchObject({ max_total: 599, allergens: ['peanut'] });
    expect((await a.chat('one more')).error).toBe('over_budget');
    expect((await a.cart()).total).toBe(544);
    expect(await a.orders()).toEqual([]);
  });

  it('accepts a spelling via Hinglish and never assumes permission from it', async () => {
    const a = await customer();
    expect((await a.chat('mujhe chilli panner dikhao')).reply).toContain('Chilli Paneer');
    const list = await a.chat('haan');
    expect(list.choices[0].name).toContain('Chilli Paneer');
    expect(list.cart.lines).toEqual([]);
    await a.chat('add dossa');
    expect((await a.chat('no')).review).toBeNull();
    expect((await a.chat('yes')).order_id).toBeUndefined();
    expect((await a.cart()).lines).toEqual([]);
    expect(await a.orders()).toEqual([]);
  });

  it('rejects outdated suggestions, unrelated approvals and unsupported allergens', async () => {
    const a = await customer();
    await a.chat('dossa');
    await a.add('D0001');
    const changed = await a.chat('yes');
    expect(changed.choices ?? []).toHaveLength(0);
    expect(changed.cart.total).toBe(343);
    await a.chat('review order');
    const unknown = await a.chat('dossa without peenuts');
    expect(unknown.reply).toMatch(/allerg/i);
    expect(unknown.alternative).toBeUndefined();
    await a.chat('yes');
    expect(await a.orders()).toHaveLength(0);
  });

  it('calculates from current quantity, asks about fractions, and never treats edits as checkout', async () => {
    const a = await customer({ budget: 3000 });
    await a.add('D0001', 2);
    const original = await a.chat('review order');
    const cost = await a.chat('How much would it cost if I double it?');
    expect(cost.reply).toContain('₹1372');
    expect(cost.cart.total).toBe(686);
    expect(cost.review).toBeNull();
    const update = await a.chat('yes, but double it');
    expect(update.cart.total).toBe(1372);
    expect(update.review.turn).not.toBe(original.review.turn);
    expect((await a.chat('halve it')).cart.total).toBe(686);
    expect((await a.chat('ek aur')).cart.total).toBe(1029);
    expect((await a.chat('half it')).review).toBeNull();
    expect((await a.chat('one less')).cart.total).toBe(686);
    expect((await a.chat('isko double kar do')).cart.total).toBe(1372);
    expect((await a.chat("don't double it")).cart.total).toBe(1372);
    expect((await a.chat('yes')).order_id).toBeUndefined();
    expect(await a.orders()).toEqual([]);
  });
  it('retains two separate approvals when a relative edit crosses ₹2000', async () => {
    const a = await customer({ city: 'Hyderabad', budget: 3000, allergens: [] });
    await a.add('D0076', 3);
    const original = await a.chat('review order');
    const first = await a.chat('double it');
    expect(first.cart.total).toBe(2058);
    expect(first.review.stage).toBe(1);
    const stale = await a.api('/api/chat', { message: 'yes', review: original.review.turn });
    expect(stale.order_id).toBeUndefined();
    expect((await a.chat('yes')).review.stage).toBe(2);
    expect(await a.orders()).toHaveLength(0);
    await a.chat('yes again');
    expect(await a.orders()).toHaveLength(1);
  });
  it('asks which of several lines to double and rejects a stale reply', async () => {
    const a = await customer({ budget: 3000 });
    expect((await a.chat('double it')).reply).toMatch(/empty/i);
    await a.add('D0005');
    await a.add('D0009');
    const q = await a.chat('double it');
    expect(q.reply).toMatch(/which cart item/i);
    expect(q.review).toBeNull();
    const choice = await a.chat('the second one');
    expect(choice.cart.lines.map((l: any) => l.quantity)).toEqual([1, 2]);
    await a.chat('triple it');
    await a.add('D0005');
    const before = await a.cart();
    expect((await a.chat('1')).reply).toMatch(/changed/i);
    expect(await a.cart()).toEqual(before);
    expect(await a.orders()).toHaveLength(0);
  });
  it('compares only displayed options and clarifies tied prices', async () => {
    const a = await customer({ budget: 1000 });
    await a.chat('chilli paneer');
    const fastest = await a.chat('which one is fastest?');
    expect(fastest.reply).toContain('Option 3');
    expect(fastest.cart.lines).toHaveLength(0);
    const tie = await a.chat('add the cheapest one');
    expect(tie.reply).toMatch(/tie/i);
    expect(tie.cart.lines).toHaveLength(0);
    const choice = await a.chat('pick the fastest');
    expect(choice.cart.lines[0].name).toBe('Chilli Paneer (Combo)');
    expect(choice.review).toBeTruthy();
    expect(await a.orders()).toHaveLength(0);
  });
  it('gets the next three options from a fresh search, keeping filters and list numbers', async () => {
    const a = await customer();
    const first = await a.chat('show me dosa under 400');
    const next = await a.chat('show me more');
    expect(next.choices.length).toBeGreaterThan(0);
    const previous = first.choices.map((d: any) => d.id);
    expect(
      next.choices.every((d: any) => !previous.includes(d.id) && d.name.includes('Dosa') && d.price < 400),
    ).toBe(true);
    const picked = await a.chat('first');
    expect(picked.cart.lines[0].dish_id).toBe(next.choices[0].id);
  });
});

describe('Option and portion follow-ups', { timeout: 120000 }, () => {
  it('binds make first 2 to the corrected dosa list and separates replacement from checkout', async () => {
    const a = await customer({ diet: 'nonveg', budget: 1000 });
    const paneer = (await a.chat('Show chilli paneer')).choices[2];
    expect(paneer).toMatchObject({ name: 'Chilli Paneer (Combo)', restaurant_id: 'R115' });
    await a.chat('Add option 3');
    const before = await a.cart();
    expect((await a.chat('doas')).alternative).toBe('Show Dosa');
    const list = await a.chat('yes');
    expect(list.choices[0]).toMatchObject({ name: 'Masala Dosa (Large)', restaurant_id: 'R085', price: 272 });
    const prompt = await a.chat('make first 2');
    expect(prompt.reply).toContain('2 × Masala Dosa (Large) from Sweet Corner 85 for ₹544');
    expect(prompt.alternative).toBe('Switch restaurant');
    expect(prompt.review).toBeNull();
    expect(await a.cart()).toEqual(before);
    expect(await a.orders()).toEqual([]);
    const changed = await a.chat('switch restaurant');
    expect(changed.cart.lines).toMatchObject([{ dish_id: list.choices[0].id, quantity: 2 }]);
    expect(changed.cart.total).toBe(544);
    expect(changed.review.stage).toBe(0);
    expect(await a.orders()).toEqual([]);
    expect((await a.chat('yes')).order_id).toBeTruthy();
  });

  it('does not replace after no, a bare yes, or a changed cart', async () => {
    const a = await customer({ budget: 1000 });
    await a.add('D0001');
    const before = await a.cart();
    for (const response of ['no', 'yes']) {
      await a.chat('show masala dosa');
      expect((await a.chat('make the first one two portions')).alternative).toBe('Switch restaurant');
      await a.chat(response);
      await a.chat('switch restaurant');
      expect(await a.cart()).toEqual(before);
    }
    await a.chat('show masala dosa');
    const offered = await a.chat('add 2 of option 1');
    expect(offered.alternative).toBe('Switch restaurant');
    await a.add('D0001');
    const revised = await a.cart();
    await a.chat('switch restaurant');
    expect(await a.cart()).toEqual(revised);
    expect(await a.orders()).toEqual([]);
  });
  it('refuses invalid counts, stale options and over-budget switches', async () => {
    const a = await customer();
    const prior = await a.add('D0001');
    for (const command of ['make first 0', 'make option 3 21', 'make first 2', 'make fourth 2']) {
      await a.chat('show masala dosa');
      const result = await a.chat(command);
      expect(result.alternative).toBeUndefined();
      expect(result.cart.total).toBe(prior.total);
      expect(result.review).toBeNull();
      if (command === 'make first 2') expect(result.error).toBe('over_budget');
    }
    const b = await customer({ budget: 1000 });
    await b.chat('show masala dosa');
    await b.add('D0001');
    expect((await b.chat('make first 2')).reply).toMatch(/changed/);
    expect((await b.cart()).total).toBe(343);
    expect(await b.orders()).toEqual([]);
  });
  it('uses list positions, sets an existing dish to exactly two and never selects from an old review', async () => {
    const a = await customer({ budget: 1000 });
    const list = await a.chat('show masala dosa');
    await a.chat('second');
    await a.chat('show masala dosa');
    const selected = await a.chat('make option 2 x2');
    expect(selected.cart.lines).toMatchObject([{ dish_id: list.choices[1].id, quantity: 2 }]);
    expect(selected.cart.total).toBe(544);
    expect(selected.review).toBeTruthy();
    const stale = await a.chat('make first 3');
    expect(stale.review).toBeNull();
    expect(stale.cart.total).toBe(544);
    expect(await a.orders()).toEqual([]);
  });
});

describe('Conversational food search through MCP', { timeout: 90000 }, () => {
  it.each([
    ['hey can you show me like a pav bhaji', /pav bhaji/i],
    ['can I get like dosa', /dosa/i],
    ['what else you can give me under 500 suggest me some food', /\S/],
    ['kya aapke pass Kuchh khane ko Milega Jaise noodles ya Kuchh aur', /noodles/i],
  ] as const)('searches for %s without editing the cart', async (message, dish) => {
    const a = await customer();
    const response = await a.chat(message);
    expect(response.choices, response.reply).toHaveLength(3);
    expect(response.events.map((e: { tool: string }) => e.tool)).toEqual(['view_cart', 'search_restaurants']);
    const { dishes } = loadDataset();
    for (const choice of response.choices) {
      const item = dishes.find((d) => d.id === choice.id)!;
      expect(item.name).toMatch(dish);
      expect(item.price).toBeLessThan(500);
      expect(item.veg_type).toBe('veg');
      expect(item.allergens).not.toContain('peanut');
    }
    expect(response.cart.lines).toHaveLength(0);
    expect(response.review).toBeNull();
  });

  it('preserves the requested whole-cart cap after a broad suggestion and a follow-up', async () => {
    const a = await customer({ budget: 1000 });
    const options = await a.chat('What else can you give me under ₹150? Suggest me some food.');
    expect(options.choices, options.reply).toHaveLength(3);
    const names = options.choices.map((d: { name: string }) => d.name.replace(/ \(.+\)$/, ''));
    expect(new Set(names).size).toBe(3);
    const selected = await a.chat('Add first');
    expect(selected.cart.total).toBeLessThan(150);
    expect(selected.cart.constraints.max_total).toBe(149);
    const blocked = await a.chat('double it');
    expect(blocked.cart.total).toBe(selected.cart.total);
    expect(await a.orders()).toHaveLength(0);
  });
  it('keeps suggestion order on more without repeating IDs', async () => {
    const a = await customer();
    const first = await a.chat('Suggest me some food under 500');
    const next = await a.chat('Show more');
    expect(first.choices).toHaveLength(3);
    expect(next.choices).toHaveLength(3);
    const ids = [...first.choices, ...next.choices].map((d) => d.id);
    expect(new Set(ids).size).toBe(6);
  });
});

describe('Multiple food searches through MCP', { timeout: 90000 }, () => {
  it('shows both dishes from the reported phrase, keeps selection numbers and prevents mixed checkout', async () => {
    const a = await customer();
    const list = await a.chat('hey can you show me masala dosa and Pav Bhaji');
    expect(list.choices, list.reply).toHaveLength(2);
    expect(list.choices[0].name).toMatch(/masala dosa/i);
    expect(list.choices[1].name).toMatch(/pav bhaji/i);
    expect(list.reply).toMatch(/different restaurants/);
    expect(list.events.map((e: { tool: string }) => e.tool)).toEqual([
      'view_cart',
      'search_restaurants',
      'search_restaurants',
    ]);
    expect(list.cart.lines).toHaveLength(0);
    expect((await a.chat('add both')).cart.lines).toHaveLength(0);
    const next = await a.chat('2');
    expect(next.cart.lines[0].dish_id).toBe(list.choices[1].id);
    expect(next.review).toBeTruthy();
    expect(await a.orders()).toHaveLength(0);
  });
  it('keeps diet, budget, allergens, time and subjects across more and refinements', async () => {
    const a = await customer();
    const first = await a.chat(
      'Show me Masala Dosa and Pav Bhaji under ₹300 within 30 minutes without peanuts and eggs',
    );
    expect(first.choices, first.reply).toHaveLength(2);
    const more = await a.chat('show more');
    expect(more.choices?.length, more.reply).toBeGreaterThan(0);
    for (const item of more.choices) {
      expect(first.choices.map((x: { id: string }) => x.id)).not.toContain(item.id);
      expect(item.price).toBeLessThan(300);
      expect(item.eta_minutes).toBeLessThanOrEqual(30);
      expect(item.name).toMatch(/dosa|pav bhaji/i);
      expect(item.veg_type).toBe('veg');
      expect(item.allergens).not.toContain('peanut');
    }
    const cheap = await a.chat('under 150');
    expect(cheap.reply).toMatch(/no eligible match for masala dosa/i);
    expect(cheap.choices[0].name).toMatch(/pav bhaji/i);
    const add = await a.chat('first');
    expect(add.cart.constraints.max_total).toBe(149);
    expect(add.cart.constraints.allergens).toContain('egg');
    expect((await a.chat('double it')).cart.total).toBe(add.cart.total);
  });
  it('lists up to three separate subjects including Hinglish and clarifies unknown exclusions', async () => {
    const a = await customer();
    const list = await a.chat('Mujhe masala dosa aur Pav Bhaji aur Hakka noodles dikhao');
    expect(list.choices, list.reply).toHaveLength(3);
    expect(list.choices[2].name).toMatch(/hakka noodles/i);
    const unknown = await a.chat('dosa and noodles without sesame');
    expect(unknown.choices).toBeUndefined();
    expect((await a.chat('add first')).cart.total).toBe(0);
  });
  it('handles a missing dish, a forbidden dish and a real alternative without substitution', async () => {
    const a = await customer();
    const list = await a.chat('show me onion dosa, peanut chikki and chilli paneer');
    expect(list.reply).toMatch(/onion dosa, peanut chikki/);
    expect(list.choices).toHaveLength(1);
    expect(list.choices[0].name).toMatch(/chilli paneer/i);
    expect(list.cart.total).toBe(0);
    const none = await a.chat('butter chicken and chicken biryani');
    expect(none.choices).toBeUndefined();
    expect(none.reply).toMatch(/no eligible match/i);
  });
  it('asks about spelling before searching both names and never treats that as checkout', async () => {
    const a = await customer();
    const suggestion = await a.chat('Show doas and chily panner under 300');
    expect(suggestion.reply).toMatch(/did you mean/i);
    const list = await a.chat('yes');
    expect(list.choices, list.reply).toHaveLength(2);
    expect(list.choices[0].name).toMatch(/dosa/i);
    expect(list.choices[1].name).toMatch(/chilli paneer/i);
    expect(list.cart.total).toBe(0);
    expect(await a.orders()).toHaveLength(0);
  });
  it('offers both Indian and Chinese cuisines without needing a provider', async () => {
    const a = await customer();
    const reply = await a.chat('Hey can you show me Indian and Chinese food');
    expect(reply.choices, reply.reply).toHaveLength(2);
    const { restaurants } = loadDataset();
    const cuisines = reply.choices.map(
      (d: { restaurant_id: string }) => restaurants.find((r) => r.id === d.restaurant_id)?.cuisine,
    );
    expect(cuisines[0]).toMatch(/Indian/);
    expect(cuisines[1]).toBe('Chinese');
  });
});

it('limits automatic transcripts to catalogue lookups, even when checkout is pending', async () => {
  const a = await customer();
  const list = await a.api('/api/chat', { message: 'show me dosa and pav bhaji', voiceSearch: true });
  expect(list.choices).toHaveLength(2);
  const before = await a.chat('2');
  expect(before.review).toBeTruthy();
  for (const message of [
    'yes',
    'haan',
    'yes again',
    'add dosa',
    'cancel order',
    'Switch restaurant',
    'remove pav bhaji',
  ]) {
    const res = await fetch(url + '/api/chat', {
      method: 'POST',
      headers: a.headers,
      body: JSON.stringify({ message, voiceSearch: true }),
    });
    expect(res.status).toBe(400);
  }
  expect((await a.api('/api/chat/history')).review.turn).toBe(before.review.turn);
  expect((await a.cart()).total).toBe(before.cart.total);
  expect(await a.orders()).toHaveLength(0);
  const changed = await a.api('/api/chat', { message: 'show me dosa and pav bhaji', voiceSearch: true });
  expect(changed.review).toBeNull();
  expect((await a.chat('yes')).order_id).toBeUndefined();
  expect(await a.orders()).toHaveLength(0);
}, 90000);

it('only permits read tools when speech recognition sounds like an implicit cart edit', async () => {
  const a = await customer();
  await a.chat('show dosa');
  await a.chat('first');
  const before = await a.cart();
  const result = await a.api('/api/chat', { message: 'can I get one more', voiceSearch: true });
  expect(result.error).toBe('voice_search_only');
  expect(result.events.map((e: { tool: string }) => e.tool)).toEqual(['view_cart']);
  expect((await a.cart()).total).toBe(before.total);
  expect(await a.orders()).toHaveLength(0);
}, 60000);
