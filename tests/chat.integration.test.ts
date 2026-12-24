import { describe, expect, it, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { app } from './http-fixture.js';

const generate = vi.hoisted(() => vi.fn());
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: generate };
  },
  FunctionCallingConfigMode: { ANY: 'ANY' },
}));
const search = (args: object) => ({
  functionCalls: [{ name: 'search_restaurants', args }],
  usageMetadata: { totalTokenCount: 90 },
});
beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv('TWIGGY_ENABLE_GEMINI', 'true');
  vi.stubEnv('GOOGLE_API_KEY', 'test-double');
  generate.mockReset().mockResolvedValue(search({ query: 'Mysore Masala Dosa' }));
});
async function account(budget = 1000, city = 'Bengaluru') {
  const profile = await request(app)
    .post('/api/eval/token')
    .send({ diet: 'veg', budget, city, allergens: [] });
  const header = 'Bearer ' + profile.body.token;
  const post = (path: string, data: object) =>
    request(app).post(path).set('Authorization', header).send(data);
  const get = (path: string) => request(app).get(path).set('Authorization', header);
  const chat = async (message: string, review?: string) =>
    (await post('/api/chat', { message, review })).body;
  const add = (dish_id: string, quantity = 1) => post('/api/cart/items', { dish_id, quantity });
  return { chat, add, get, post };
}

describe('Genie via authenticated Streamable HTTP MCP', () => {
  it('grounds suggestions, remembers a choice, edits on mixed yes, and places once', async () => {
    const a = await account();
    const list = await a.chat('Which restaurants have Mysore Masala Dosa?');
    expect(list.reply).toContain('Mysore Masala Dosa');
    expect(list.cart.lines).toEqual([]);
    const first = await a.chat('add the first one');
    expect(first.review.stage).toBe(0);
    const second = await a.chat('yes, but make it two');
    expect(second.cart.lines[0].quantity).toBe(2);
    expect(second.review.turn).not.toBe(first.review.turn);
    expect(JSON.stringify(second)).not.toContain('confirmation_id');
    expect((await a.get('/api/chat/history')).body.review.turn).toBe(second.review.turn);
    const other = await account();
    expect((await other.get('/api/chat/history')).body.messages).toEqual([]);
    expect((await other.chat('yes', second.review.turn)).reply).toContain('no current review');
    const race = await Promise.all([a.chat('yes', second.review.turn), a.chat('yes', second.review.turn)]);
    expect(race.filter((r) => r.reply?.includes(' placed.'))).toHaveLength(1);
    expect((await a.chat('track order')).reply).toContain('PLACED');
    expect(generate).toHaveBeenCalledTimes(1);
  });
  it('requires two distinct approvals for a high-value order', async () => {
    const a = await account(3000, 'Hyderabad');
    await a.add('D0076', 6);
    const first = await a.chat('review order');
    expect(first.review.stage).toBe(1);
    const second = await a.chat('yes', first.review.turn);
    expect(second.review.stage).toBe(2);
    expect(second.cart.total).toBe(2058);
    expect((await a.chat('yes')).cart.total).toBe(2058);
    expect((await a.chat('yes again')).reply).toContain('placed.');
    expect(generate).not.toHaveBeenCalled();
  });
  it('invalidates on decline or unrelated text and rejects stale cart version', async () => {
    const a = await account();
    await a.add('D0001');
    for (const reply of ['no', 'something nice']) {
      const preview = await a.chat('review order');
      await a.chat(reply);
      expect((await a.chat('yes', preview.review.turn)).reply).toContain('no current review');
    }
    const preview = await a.chat('review order');
    await a.add('D0001');
    const stale = await a.chat('yes', preview.review.turn);
    expect(stale.error).toBe('stale_confirmation');
    expect(stale.cart.total).toBe(686);
  });
  it('prevents tool injection and handles provider limits without replay', async () => {
    const a = await account();
    generate.mockResolvedValueOnce({ functionCalls: [{ name: 'place_order', args: {} }] });
    expect((await a.chat('Order rice')).cart.total).toBe(0);
    generate.mockRejectedValueOnce({ status: 429 });
    expect((await a.chat('Order rice')).error).toBe('rate_limited');
    expect(generate).toHaveBeenCalledTimes(2);
  });
  it('honors a stricter budget across edits, even if the model omits it', async () => {
    const a = await account();
    generate.mockResolvedValue(search({ query: 'Mysore Masala Dosa' }));
    await a.add('D0001');
    const result = await a.chat('make it two under ₹686');
    expect(result.error).toBe('over_budget');
    expect(result.cart.total).toBe(343);
    expect((await a.chat('make it two')).error).toBe('over_budget');
  });
  it('streams tool events and swaps for a milder dish', async () => {
    const a = await account();
    await a.add('D0001');
    const response = await a
      .post('/api/chat', { message: 'Swap the dosa for something less spicy' })
      .set('Accept', 'application/x-ndjson');
    const events = response.text
      .trim()
      .split('\n')
      .map((s) => JSON.parse(s));
    expect(events[0].state).toBe('started');
    expect(events.map((e) => e.type)).toContain('text');
    expect(events.at(-1).cart.lines[0].spice_level).toBeLessThan(4);
    expect(events.at(-1).review.stage).toBe(0);
    expect(response.text).not.toMatch(/confirmation_id|Bearer |delivery location not provided/);
  });
  it('rolls back a failed swap and refuses an ambiguous edit', async () => {
    const a = await account();
    expect((await a.chat('make it two')).reply).toContain('empty');
    await a.add('D0001');
    const swap = await a.post('/api/cart/items', {
      dish_id: 'D0002',
      action: 'swap',
      replace_dish_id: 'D0001',
    });
    expect(swap.status).toBe(400);
    expect((await a.get('/api/cart')).body.lines[0].dish_id).toBe('D0001');
    await a.add('D0003');
    expect((await a.chat('make it two')).reply).toContain('Which cart item');
  });

  it('uses search, add and preview for a clear order without exposing the approval secret', async () => {
    const a = await account();
    const result = await a.chat('Order a Mysore Masala Dosa under 400');
    expect(result.events.map((e: { tool: string }) => e.tool)).toEqual([
      'view_cart',
      'search_restaurants',
      'add_to_cart',
      'preview_order',
    ]);
    expect(result.review.stage).toBe(0);
    expect(result.reply).toContain('min');
    expect(result.cart.total).toBeLessThan(400);
    expect(JSON.stringify(result)).not.toContain('confirmation_id');
    expect(generate).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(generate.mock.calls[0][0])).not.toContain('place_order');
  });
  it('blocks a review after a tighter budget or a new conflicting allergy', async () => {
    const a = await account();
    await a.add('D0001');
    await a.chat('Show me other options under 300');
    expect((await a.chat('review order')).error).toBe('over_budget');
    expect((await a.chat('yes')).reply).toContain('no current review');
    const b = await account();
    await b.add('D0003');
    await b.chat('Find food without gluten');
    expect((await b.chat('review order')).error).toBe('revalidation');
  });
  it('does not send an unlisted allergy to the model for guessing', async () => {
    const a = await account();
    expect((await a.chat('Order lunch, allergic to sesame')).reply).toContain('cannot verify');
    expect(generate).not.toHaveBeenCalled();
  });
});

describe('Gemini search diagnostics and catalogue fallback', () => {
  it('keeps a simple browse request read-only on schema rejection', async () => {
    const a = await account();
    generate.mockRejectedValueOnce({
      status: 400,
      message: 'Invalid functionDeclarations schema PRIVATE_TOKEN',
    });
    // A size suffix still exercises the planner and the read-only fallback.
    const result = await a.chat('Show me Mysore masala dosa regular');
    expect(result.error).toBe('provider_schema');
    expect(result.reply).toContain('Using direct catalogue search');
    expect(result.reply).not.toMatch(/HTTP 400|provider_schema/);
    expect(result.reply).toContain('Masala Dosa');
    expect(result.events.map((e: { tool: string }) => e.tool)).toEqual(['view_cart', 'search_restaurants']);
    expect(result.cart.total).toBe(0);
    expect(JSON.stringify(result)).not.toContain('PRIVATE_TOKEN');
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ status: 403 }, 'provider_access'],
    [{ status: 404 }, 'provider_model'],
    [{ status: 429 }, 'rate_limited'],
    [{ status: 503 }, 'provider_busy'],
    [{ name: 'TimeoutError' }, 'provider_timeout'],
    [new Error('fetch failed'), 'provider_network'],
  ])('never converts a failed order request into a write (%s)', async (reason, code) => {
    const a = await account();
    generate.mockRejectedValueOnce(reason);
    const result = await a.chat('Order masala dosa');
    expect(result.error).toBe(code);
    expect(result.events).toHaveLength(1);
    expect(result.cart.total).toBe(0);
    expect(result.review).toBeNull();
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('uses a compact request and validates limits before calling MCP', async () => {
    const a = await account();
    generate.mockResolvedValueOnce(
      search({ query: 'dosa', veg: true, allergens: ['peanut'], max_total: 400 }),
    );
    const result = await a.chat('Order vegetarian dosa');
    const schema = generate.mock.calls[0][0].config.tools[0].functionDeclarations[0].parametersJsonSchema;
    expect(schema.required).toEqual(['query']);
    expect(schema.properties.constraints).toBeUndefined();
    expect(JSON.stringify(schema)).not.toMatch(/exclusiveMinimum|additionalProperties|9007199254740991/);
    expect(result.cart.constraints).toMatchObject({ veg: true, allergens: ['peanut'], max_total: 400 });
    expect(result.cart.total).toBeLessThanOrEqual(400);
  });

  it('asks for clarification on invalid arguments instead of ignoring a restriction', async () => {
    const a = await account();
    generate.mockResolvedValueOnce(search({ query: 'dosa', allergens: ['unknown'] }));
    const result = await a.chat('Which restaurants have Mysore dosa?');
    expect(result.error).toBe('invalid_filters');
    expect(result.events).toHaveLength(1);
  });
});

describe('Common searches and follow-up choices during provider outages', () => {
  it('handles a misspelled biryani request and spicy food without waiting for Gemini', async () => {
    const a = await account(500);
    generate.mockRejectedValue({ name: 'TimeoutError' });
    const biryani = await a.chat('Need briyani');
    expect(biryani.reply).toContain('couldn’t find Biryani in Bengaluru');
    expect(biryani.reply).not.toMatch(/Rasmalai|Brownie|Custard/);
    expect(biryani.cart.lines).toHaveLength(0);
    expect(biryani.choices ?? []).toEqual([]);
    const rice = await a.chat(biryani.alternative);
    expect(rice.choices.length).toBeGreaterThan(0);
    expect(
      rice.choices.every((d: any) => /rice/i.test(d.name) && d.price <= 500 && d.veg_type === 'veg'),
    ).toBe(true);
    const options = await a.chat('Show me spicy food');
    expect(options.choices).toHaveLength(3);
    expect(options.choices.every((d: any) => d.spice_level >= 3)).toBe(true);
    expect(generate).not.toHaveBeenCalled();
  });
  it('uses the third displayed dish for “third one” even if the next provider call would return 503', async () => {
    const a = await account(500);
    generate
      .mockResolvedValueOnce(search({ query: 'Mysore Masala Dosa' }))
      .mockRejectedValue({ status: 503 });
    const list = await a.chat('Find a South Indian breakfast for me');
    const result = await a.chat('third one');
    expect(result.cart.lines[0]?.dish_id).toBe(list.choices[2].id);
    expect(result.review.stage).toBe(0);
    expect(result.events.map((e: any) => e.tool)).toEqual(['view_cart', 'add_to_cart', 'preview_order']);
    expect(generate).toHaveBeenCalledTimes(1);
  });
});

it('answers quick filters without model access and refuses a choice from a previous chat', async () => {
  const a = await account(500);
  const price = await a.chat('Find food under ₹300');
  expect(price.choices.length).toBeGreaterThan(0);
  expect(price.choices.every((d: any) => d.price < 300)).toBe(true);
  const fast = await a.chat('Find a meal within 30 minutes');
  expect(fast.choices.length).toBeGreaterThan(0);
  expect(fast.choices.every((d: any) => d.eta_minutes <= 30)).toBe(true);
  await a.post('/api/chat/new', {});
  const stale = await a.chat('third one');
  expect(stale.cart.lines).toHaveLength(0);
  expect(stale.review).toBeNull();
  expect(generate).not.toHaveBeenCalled();
});

it('preserves servings when selecting a dish for two and checks the whole meal against budget', async () => {
  generate.mockResolvedValue(search({ query: 'chicken biryani' }));
  const issued = await request(app)
    .post('/api/eval/token')
    .send({ diet: 'nonveg', city: 'Mumbai', allergens: [] });
  const headers = { Authorization: 'Bearer ' + issued.body.token };
  const send = async (message: string) =>
    (await request(app).post('/api/chat').set(headers).send({ message }).expect(200)).body;
  const offered = await send('chicken biryani for two');
  expect(offered.choices.length).toBeGreaterThan(0);
  const selected = await send('Add option 1');
  expect(selected.cart.lines[0].quantity).toBe(2);
  expect(selected.cart.total).toBe(offered.choices[0].price * 2);
  expect(selected.cart.total).toBeLessThanOrEqual(500);
  expect(selected.review.stage).toBe(0);
});

it('prevents substitution when a requested restaurant is not in the city', async () => {
  const a = await account();
  const b = await a.chat('Order from Missing Kitchen 98, whatever they recommend');
  expect(b.cart.lines).toHaveLength(0);
  expect(b.review).toBeNull();
  expect(b.reply).toMatch(/restaurant.*\?/i);
  expect(b.events.map((e: any) => e.tool)).toEqual(['view_cart', 'search_restaurants']);
});
it('isolates saved receipts and omits the address and approval data', async () => {
  const a = await account(),
    b = await account();
  await a.add('D0001');
  const preview = await a.chat('review order');
  expect((await a.get('/api/orders')).body.orders).toEqual([]);
  const placed = await a.chat('yes', preview.review.turn);
  const receipts = (await a.get('/api/orders')).body.orders;
  expect(receipts).toHaveLength(1);
  expect(receipts[0]).toMatchObject({
    id: placed.order_id,
    total: 343,
    lines: [{ dish_id: 'D0001', quantity: 1, line_total: 343 }],
  });
  expect(JSON.stringify(receipts)).not.toMatch(/address|confirmation|user_id/);
  expect((await b.get('/api/orders')).body.orders).toEqual([]);
  await request(app).get('/api/orders').expect(401);
});
it('records model failures as unknown token usage and makes the no-model option fail closed', async () => {
  const a = await account();
  const off = await request(app)
    .post('/api/eval/token')
    .send({ diet: 'veg', city: 'Bengaluru', allergens: [] });
  const blocked = await request(app)
    .post('/api/chat')
    .set('Authorization', 'Bearer ' + off.body.token)
    .set('X-Twiggy-No-Model', '1')
    .send({ message: 'suggest a light meal' });
  expect(blocked.body.error).toBe('model_disabled');
  expect(generate).not.toHaveBeenCalled();
  generate.mockRejectedValueOnce({ status: 503 });
  const failed = await a.chat('suggest a light meal');
  expect(failed.usage).toMatchObject({ calls: 1, total_tokens: null });
  expect(failed.error).toBe('provider_busy');
});

it('does not add a dessert when a model loses the requested dish', async () => {
  const a = await account();
  generate.mockResolvedValueOnce(search({ query: 'Biryani Express 31' }));
  const response = await a.chat('Order briyani');
  expect(response.cart.lines).toEqual([]);
  expect(response.review).toBeNull();
  expect(response.reply).toContain('Biryani in Bengaluru');
  expect(response.events.map((event: any) => event.tool)).toEqual(['view_cart', 'search_restaurants']);
});

it('reports provider-disabled status and refuses to label an offline session as live', async () => {
  const a = await account();
  const old = process.env.TWIGGY_NO_MODEL;
  try {
    process.env.TWIGGY_NO_MODEL = '1';
    const ready = await a.get('/api/ready');
    expect(ready.body.model_enabled).toBe(false);
    const result = await a
      .post('/api/chat', { message: 'Do you have rasmalai?' })
      .set('X-Twiggy-Require-Model', 'gemini-sample');
    expect(result.status).toBe(409);
    expect(result.body.error).toBe('provider_disabled');
    expect((await a.get('/api/chat/history')).body.messages).toEqual([]);
    expect(generate).not.toHaveBeenCalled();
  } finally {
    if (old === undefined) delete process.env.TWIGGY_NO_MODEL;
    else process.env.TWIGGY_NO_MODEL = old;
  }
});

it('counts provider attempts before dispatch, rejecting exhausted or invalid allowances', async () => {
  const { requestBudget } = await import('../src/agent/provider-budget.js');
  const a = requestBudget('2');
  expect([a.take(), a.take(), a.take(), a.available()]).toEqual([true, true, false, false]);
  for (const value of [undefined, '0', '-1', 'no', '', '2.5'])
    expect(requestBudget(value).take()).toBe(false);
});

it('recovers a conversational browse after a timeout without allowing an edit', async () => {
  const a = await account();
  generate.mockRejectedValueOnce({ name: 'TimeoutError' });
  const answer = await a.chat('Do you have rasmalai?');
  expect(answer.error).toBe('provider_timeout');
  expect(answer.choices[0].name).toContain('Rasmalai');
  expect(answer.cart.lines).toHaveLength(0);
  expect(answer.review).toBeNull();
  expect(answer.usage.calls).toBe(1);
});

describe('Optional production planner with an intercepted SDK', () => {
  it('uses GEMINI_API_KEY alone, counts one attempt and never includes credentials in chat', async () => {
    vi.stubEnv('GOOGLE_API_KEY', '');
    vi.stubEnv('GEMINI_API_KEY', 'fake-gemini-key');
    const a = await account();
    const read = async () => (await a.get('/api/ready')).body;
    const before = await read();
    expect(before.model_enabled).toBe(true);
    const q = await a.chat('Which restaurants have Mysore Masala Dosa?');
    expect(q.usage.calls).toBe(1);
    expect(q.choices.length).toBeGreaterThan(0);
    expect(generate).toHaveBeenCalledTimes(1);
    const after = await read();
    expect(after.chat_quota.remaining).toBe(before.chat_quota.remaining - 1);
    expect(JSON.stringify([before, after, q, generate.mock.calls])).not.toContain('fake-gemini-key');
    expect((await a.get('/api/voice/status')).body.enabled).toBe(false);
  });
  it('uses no attempts on forced offline turns or automatic speech searches', async () => {
    const a = await account();
    const before = (await a.get('/api/ready')).body.chat_quota;
    const msg = { message: 'Do you have rasmalai?' };
    const offline = (await a.post('/api/chat', msg).set('X-Twiggy-No-Model', '1')).body;
    const spoken = (await a.post('/api/chat', { ...msg, voiceSearch: true })).body;
    for (const turn of [offline, spoken]) {
      expect(turn.choices[0].name).toContain('Rasmalai');
      expect(turn.usage.calls).toBe(0);
    }
    expect((await a.get('/api/ready')).body.chat_quota).toEqual(before);
    expect(generate).not.toHaveBeenCalled();
  });
  it('retains the cart on an ungrounded planner suggestion for a vague order', async () => {
    const a = await account();
    const result = await a.chat('Order whatever sounds comforting tonight');
    expect(generate).toHaveBeenCalledTimes(1);
    expect(result.choices.length).toBeGreaterThan(0);
    expect(result.cart.lines).toEqual([]);
    expect(result.review).toBeNull();
    expect(result.events.map((e: any) => e.tool)).toEqual(['view_cart', 'search_restaurants']);
  });
  it('rejects a mismatched model and disables an incomplete opt-in without a request', async () => {
    const a = await account();
    const data = { message: 'Which restaurants have Mysore Masala Dosa?' };
    const mismatch = await a.post('/api/chat', data).set('X-Twiggy-Require-Model', 'gemini-wrong');
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error).toBe('model_mismatch');
    vi.stubEnv('GEMINI_MODEL', '');
    expect((await a.get('/api/ready')).body.model_enabled).toBe(false);
    const disabled = await a.post('/api/chat', data).set('X-Twiggy-Require-Model', 'gemini-other');
    expect(disabled.body.error).toBe('provider_disabled');
    expect(generate).not.toHaveBeenCalled();
  });
  it('counts a refused Google attempt once and withholds provider error details', async () => {
    const a = await account();
    const before = (await a.get('/api/ready')).body.chat_quota.remaining;
    generate.mockRejectedValueOnce({ status: 429, message: 'sensitive-error-detail' });
    const reply = await a.chat('Do you have rasmalai?');
    expect(reply.usage.calls).toBe(1);
    expect(reply.error).toBe('rate_limited');
    expect(reply.cart.total).toBe(0);
    expect(JSON.stringify(reply)).not.toContain('sensitive-error-detail');
    expect((await a.get('/api/ready')).body.chat_quota.remaining).toBe(before - 1);
    expect(generate).toHaveBeenCalledTimes(1);
  });
});
