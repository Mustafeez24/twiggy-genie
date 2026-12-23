import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';

const { values } = parseArgs({
  options: { base: { type: 'string' }, revision: { type: 'string' }, release: { type: 'boolean' } },
});
const base = new URL(values.base || process.env.PUBLIC_BASE_URL || 'http://localhost:3000');
const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
if (
  (base.protocol !== 'https:' && !(local && base.protocol === 'http:')) ||
  base.username ||
  base.password ||
  base.pathname !== '/' ||
  base.search ||
  base.hash
)
  throw new Error('Use an HTTPS origin or local development origin.');
const clients: Client[] = [];
let step = 'readiness';
function mark(next: string) {
  console.log('PASS', step);
  step = next;
}
async function http(
  path: string,
  token?: string,
  body?: object,
  accept = 'application/json',
  expected = 200,
) {
  const response = await fetch(new URL(path, base), {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(path === '/api/ready' ? 100000 : 30000),
    headers: {
      accept,
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(response.status, expected);
  return response;
}
const profile = { diet: 'veg', city: 'Bengaluru', allergens: ['peanut'], budget: 500 };
async function issue(p = profile) {
  const data = await (await http('/api/eval/token', undefined, p)).json();
  assert.deepEqual(Object.keys(data), ['token']);
  assert(typeof data.token === 'string' && data.token.length > 10);
  return data.token as string;
}
async function connect(token: string) {
  const client = new Client({ name: 'twiggy-release-client', version: '1.0.0' });
  clients.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/mcp', base), {
      requestInit: { redirect: 'error', headers: { Authorization: 'Bearer ' + token } },
    }),
  );
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'add_to_cart',
    'cancel_order',
    'get_menu',
    'place_order',
    'preview_order',
    'search_restaurants',
    'track_order',
    'view_cart',
  ]);
  assert(
    tools.every(
      (t) =>
        t.inputSchema.type === 'object' &&
        t.outputSchema?.type === 'object' &&
        t.outputSchema.properties?.result,
    ),
  );
  async function call(name: string, args: Record<string, unknown> = {}, blocked = false) {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 20000 });
    if (blocked) {
      assert.equal(r.isError, true);
      return;
    }
    assert(
      !r.isError &&
        r.structuredContent &&
        typeof r.structuredContent === 'object' &&
        'result' in r.structuredContent,
    );
    return r.structuredContent.result as any;
  }
  assert.equal((await call('view_cart')).lines.length, 0);
  return call;
}
async function orderCount(token: string) {
  return (await (await http('/api/orders', token)).json()).orders.length;
}
async function stream(token: string, id: string) {
  const r = await http('/api/orders/' + id + '/events', token, undefined, 'text/event-stream');
  assert(r.headers.get('content-type')?.includes('text/event-stream'));
  const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  let text = '';
  try {
    while (!text.includes('\n\n') && text.length < 32000) {
      const part = await reader.read();
      if (part.done) break;
      text += part.value;
    }
    const data = text.split('\n').find((line) => line.startsWith('data: '));
    assert(data && JSON.parse(data.slice(6)).order_id === id);
  } finally {
    await reader.cancel();
  }
}
async function chat(token: string, message: string) {
  const response = await fetch(new URL('/api/chat', base), {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(35000),
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      Accept: 'application/x-ndjson',
      'X-Twiggy-No-Model': '1',
    },
    body: JSON.stringify({ message }),
  });
  assert(response.ok && response.headers.get('content-type')?.includes('application/x-ndjson'));
  const frames = (await response.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const done = frames.at(-1);
  assert(done.type === 'done' && done.usage.calls === 0 && !done.error);
  assert(
    frames.some((e) => e.type === 'tool' && e.state === 'completed') && frames.some((e) => e.type === 'text'),
  );
  return done;
}
async function run() {
  const ready = await (await http('/api/ready')).json();
  if (values.revision) {
    step = 'deployed revision (expected ' + values.revision.slice(0, 7) + ')';
    assert(/^[a-f0-9]{7,40}$/i.test(values.revision));
    assert.equal(ready.revision, values.revision.toLowerCase().slice(0, 7));
    mark('readiness');
  }
  assert(ready.ok && ready.restaurants === 120 && ready.dishes === 3000 && ready.cities === 6);
  assert((await (await http('/api/health')).json()).ok);
  if (values.release) {
    assert.equal(ready.model_enabled, false);
    assert.equal((await (await http('/api/voice/status')).json()).enabled, false);
    const page = await (await http('/', undefined, undefined, 'text/html')).text();
    assert(page.includes('id="root"') && page.includes('src="/assets/'));
  }
  mark('bearer auth, fresh carts and eight typed MCP tools');
  await http('/mcp', undefined, {}, 'application/json', 401);
  // Never forward a local shell token to an explicitly selected remote server.
  const token = (!values.release && !values.base && process.env.MCP_BEARER_TOKEN) || (await issue());
  const other = await issue();
  assert(token !== other);
  const a = await connect(token),
    b = await connect(other);
  mark('search, menu, diet, allergy and budget');
  const matches = await a('search_restaurants', { query: 'Mysore Masala Dosa', restaurant_id: 'R001' });
  assert(matches.some((d: any) => d.id === 'D0001' && d.price === 343 && d.eta_minutes > 0));
  const menu = await a('get_menu', { restaurant_id: 'R001' });
  assert(menu.dishes.length === 25 && menu.dishes.some((d: any) => d.id === 'D0001' && d.eligible));
  for (const dish_id of ['D0002', 'D0010']) await a('add_to_cart', { dish_id }, true);
  await a('add_to_cart', { dish_id: 'D0001', quantity: 2 }, true);
  assert.equal((await a('view_cart')).lines.length, 0);
  mark('preview, owner binding, placement and replay protection');
  assert.equal((await a('add_to_cart', { dish_id: 'D0001' })).total, 343);
  await a('place_order', {}, true);
  const review = await a('preview_order');
  assert(review.confirmation_id && review.total === 343 && review.confirmation_stage === 0);
  const approval = { confirmation_id: review.confirmation_id };
  await b('place_order', approval, true);
  assert.equal(await orderCount(token), 0);
  const order = await a('place_order', approval);
  assert(order.order_id && order.status === 'PLACED');
  await a('place_order', approval, true);
  assert.equal(await orderCount(token), 1);
  mark('owner-only tracking, SSE and cancellation');
  const ref = { order_id: order.order_id };
  await b('track_order', ref, true);
  assert.equal((await a('track_order', ref)).order_id, order.order_id);
  await stream(token, order.order_id);
  assert.equal((await a('cancel_order', ref)).status, 'CANCELLED');
  if (values.release) {
    mark('separate approvals for ₹2,058');
    const large = await issue({ ...profile, city: 'Hyderabad', allergens: [], budget: 3000 });
    const c = await connect(large);
    await c('add_to_cart', { dish_id: 'D0076', quantity: 6 });
    const first = await c('preview_order');
    assert(first.total === 2058 && first.confirmation_stage === 1);
    await c('place_order', { confirmation_id: first.confirmation_id, second_approval: true }, true);
    const second = await c('place_order', { confirmation_id: first.confirmation_id });
    assert(
      second.pending_second_confirmation &&
        second.confirmation_stage === 2 &&
        second.confirmation_id !== first.confirmation_id,
    );
    assert.equal(await orderCount(large), 0);
    const final = await c('place_order', { confirmation_id: second.confirmation_id, second_approval: true });
    assert(final.order_id && (await orderCount(large)) === 1);
    await c('cancel_order', { order_id: final.order_id });
    mark('corrected list, two portions and separate permission to switch restaurants');
    const shopper = await issue({ ...profile, diet: 'nonveg', budget: 1000 });
    const tools = await connect(shopper);
    const initial = await chat(shopper, 'Show chilli paneer');
    const combo = initial.choices[2];
    assert(combo.restaurant_id === 'R115' && combo.name === 'Chilli Paneer (Combo)');
    await chat(shopper, 'Add option 3');
    assert.equal((await chat(shopper, 'doas')).alternative, 'Show Dosa');
    const dosa = (await chat(shopper, 'yes')).choices[0];
    assert(dosa.restaurant_id === 'R085' && dosa.name === 'Masala Dosa (Large)');
    const prompt = await chat(shopper, 'make first 2');
    assert(prompt.alternative === 'Switch restaurant' && !prompt.review && prompt.reply.includes('₹544'));
    const original = await tools('view_cart');
    assert(original.lines.length === 1 && original.lines[0].dish_id === combo.id && original.total === 272);
    const replacement = await chat(shopper, 'switch restaurant');
    const basket = await tools('view_cart');
    assert(replacement.review && basket.total === 544 && basket.lines.length === 1);
    assert(basket.lines[0].dish_id === dosa.id && basket.lines[0].quantity === 2);
    await chat(shopper, 'no');
    assert.equal(await orderCount(shopper), 0);
    mark('variety search, explicit alternatives and ordinary menu questions');
    const miss = await chat(other, 'onion dosa');
    assert(miss.alternative === 'Show other dosas' && !miss.cart.lines.length && !miss.review);
    const otherDosas = await chat(other, miss.alternative);
    assert(otherDosas.choices?.length && otherDosas.choices.every((d: any) => /dosa/i.test(d.name)));
    const sweet = await chat(other, 'Do you have rasmalai?');
    assert(sweet.choices?.length && sweet.choices.every((d: any) => /rasmalai/i.test(d.name)));
    assert(!sweet.cart.lines.length && !sweet.review);
    mark('Hinglish chat stream and refusal without provider calls');
    const found = await chat(
      other,
      'Bhai, teen sau rupaye ke andar kuch spicy vegetarian khana dikhao. Peanuts nahi chahiye.',
    );
    assert(
      found.choices?.length &&
        found.events.some((e: any) => e.tool === 'search_restaurants' && e.state === 'completed'),
    );
    const add = await chat(other, 'pehla wala add karo');
    assert(add.review && add.cart.total > 0 && add.cart.total <= 300);
    assert(!(await chat(other, 'nahi')).review && (await orderCount(other)) === 0);
  }
  console.log('PASS', step);
}
try {
  await run();
} catch {
  console.error(
    'FAIL at ' + step + '. Inspect server health and the target catalogue. Sensitive payloads withheld.',
  );
  process.exitCode = 1;
} finally {
  await Promise.allSettled(clients.map((c) => c.close()));
}
