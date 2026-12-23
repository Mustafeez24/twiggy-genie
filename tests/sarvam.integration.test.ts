import { mealWindow } from '../src/agent/suggestions.js';
import { describe, it, beforeAll, afterAll, afterEach, beforeEach, vi, expect } from 'vitest';
import request from 'supertest';
import * as store from './guard-store.js';
import { app } from './http-fixture.js';
import { enabled } from '../src/sarvam/client.js';
vi.hoisted(() => {
  process.env.NODE_ENV = 'test';
});
vi.mock('../src/db.js', () => import('./guard-store.js'));
const generate = vi.hoisted(() => vi.fn());
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: generate };
  },
  FunctionCallingConfigMode: { ANY: 'ANY' },
}));
const provider = vi.fn();
const realFetch = globalThis.fetch;
beforeAll(() => store.initialize(), 60000);
afterAll(() => store.dispose(), 30000);
beforeEach(() => {
  vi.stubEnv('SARVAM_API_KEY', 'test-only');
  vi.stubEnv('TWIGGY_ENABLE_GEMINI', 'true');
  vi.stubEnv('GOOGLE_API_KEY', 'test-only');
  vi.stubEnv('SARVAM_VOICE_ENABLED', 'true');
  vi.stubEnv('SARVAM_FALLBACK_ENABLED', 'true');
  vi.stubEnv('SARVAM_MAX_REQUESTS', '100');
  generate.mockReset().mockRejectedValue({ status: 503 });
  provider.mockReset();
  vi.stubGlobal('fetch', (url: RequestInfo | URL, init?: RequestInit) => {
    const parsed = new URL(url instanceof Request ? url.url : String(url));
    if (parsed.hostname === '127.0.0.1') return realFetch(url, init);
    if (parsed.origin !== 'https://api.sarvam.ai') throw Error('Unexpected remote request');
    return provider(parsed.pathname, init);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
async function account(budget = 1000) {
  const issued = await request(app)
    .post('/api/eval/token')
    .send({ city: 'Bengaluru', diet: 'veg', budget, allergens: [] })
    .expect(200);
  const header = 'Bearer ' + issued.body.token;
  const post = (path: string, data: object) =>
    request(app).post(path).set('Authorization', header).send(data);
  const get = (path: string) => request(app).get(path).set('Authorization', header);
  const chat = async (message: string, review?: string) =>
    (await post('/api/chat', { message, review })).body;
  const add = (dish_id: string, quantity = 1) => post('/api/cart/items', { dish_id, quantity });
  const transcribe = (lang = 'hi-IN', type = 'audio/webm') =>
    request(app)
      .post('/api/voice/transcribe?lang=' + lang)
      .set('Authorization', header)
      .set('Content-Type', type)
      .send(Buffer.from('test-clip'));
  const backup = async (message: string) =>
    (await post('/api/chat', { message }).set('X-Twiggy-Allow-Backup', '1')).body;
  return { get, post, chat, add, transcribe, backup };
}
describe(
  'Voice and search fallback with isolated PostgreSQL and mock provider responses',
  { timeout: 90000 },
  () => {
    it('requires authentication and explicit enablement, and rejects invalid clips', async () => {
      await request(app).post('/api/voice/transcribe').expect(401);
      await request(app).post('/api/voice/speak').expect(401);
      const a = await account();
      await a.transcribe('xx').expect(400);
      await a.transcribe('hi-IN', 'image/png').expect(415);
      vi.stubEnv('SARVAM_MAX_REQUESTS', '0');
      await a.transcribe().expect(503);
      expect(enabled('backup')).toBe(false);
      vi.stubEnv('SARVAM_MAX_REQUESTS', '100');
      vi.stubEnv('SARVAM_API_KEY', '');
      expect((await request(app).get('/api/voice/status')).body).toEqual({ enabled: false });
      expect(provider).not.toHaveBeenCalled();
    });
    it('transcribes a yes into a draft, preserving the pending cart until a later chat turn', async () => {
      const a = await account();
      await a.add('D0001');
      const review = await a.chat('Review order');
      provider.mockResolvedValueOnce(Response.json({ transcript: 'haan' }));
      expect((await a.transcribe()).body).toEqual({ transcript: 'haan' });
      const [path, config] = provider.mock.calls[0];
      expect(path).toBe('/speech-to-text');
      expect(config.body.get('model')).toBe('saaras:v4');
      expect(config.body.get('mode')).toBe('translit');
      expect(config.body.get('file').size).toBe(9);
      expect((await a.get('/api/orders')).body.orders).toEqual([]);
      expect((await a.get('/api/chat/history')).body.review.turn).toBe(review.review.turn);
      expect((await a.chat('haan', review.review.turn)).order_id).toMatch(/^TG-/);
    });
    it.each([
      ['en-IN', 'transcribe'],
      ['kn-IN', 'translate'],
      ['ta-IN', 'translate'],
      ['te-IN', 'translate'],
    ])('sends the expected %s mode', async (lang, mode) => {
      const a = await account();
      provider.mockResolvedValueOnce(Response.json({ transcript: 'Show dosa' }));
      await a.transcribe(lang).expect(200);
      expect(provider.mock.calls[0][1].body.get('mode')).toBe(mode);
    });
    it('limits speech to the active owner reply and omits checkout secrets', async () => {
      const a = await account(),
        b = await account();
      await a.add('D0001');
      const { reply } = await a.chat('cart dikhao');
      await b.post('/api/voice/speak', { reply }).expect(409);
      await a.post('/api/voice/speak', { reply: 'any unrelated text' }).expect(409);
      const wav = Buffer.from('RIFF0000WAVEdata');
      provider.mockResolvedValueOnce(Response.json({ audios: [wav.toString('base64')] }));
      const res = await a.post('/api/voice/speak', { reply }).expect(200);
      expect(res.headers['content-type']).toContain('audio/wav');
      expect(provider).toHaveBeenCalledTimes(1);
      const payload = JSON.parse(provider.mock.calls[0][1].body);
      expect(payload.language_code).toBe('hi-IN');
      expect(payload.text).not.toMatch(/Bengaluru|confirmation_id|Bearer|test-only/);
      await a.chat('nahi');
      await a.post('/api/voice/speak', { reply }).expect(409);
    });
    it.each([402, 429, 503])('returns safe errors on HTTP %i and never retries', async (status) => {
      const a = await account();
      provider.mockResolvedValueOnce(new Response('PRIVATE_TEST_DATA', { status }));
      const res = await a.transcribe();
      expect(res.status).toBe(status === 503 ? 502 : status);
      expect(res.text).not.toMatch(/PRIVATE_TEST_DATA|test-only/);
      expect(provider).toHaveBeenCalledTimes(1);
    });
    it('uses at most one backup call for a failed Gemini search, then waits for selection', async () => {
      const a = await account();
      provider.mockResolvedValueOnce(
        Response.json({
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    type: 'function',
                    function: { name: 'search_restaurants', arguments: JSON.stringify({ query: 'dosa' }) },
                  },
                ],
              },
            },
          ],
          usage: { total_tokens: 22, prompt_tokens: 10, completion_tokens: 12 },
        }),
      );
      const reply = await a.backup('Order a dosa under ₹300');
      expect(reply.usage.calls).toBe(2);
      expect(reply.usage.attempts[1].model).toBe('sarvam-105b');
      expect(reply.choices.length).toBeGreaterThan(0);
      expect(reply.choices.every((d: any) => d.price < 300)).toBe(true);
      expect(reply.cart.total).toBe(0);
      expect(reply.events.map((e: any) => e.tool)).toEqual(['view_cart', 'search_restaurants']);
      expect(provider).toHaveBeenCalledTimes(1);
      expect(provider.mock.calls[0][0]).toBe('/v2/chat/completions');
      expect(JSON.parse(provider.mock.calls[0][1].body).tools.map((t: any) => t.function.name)).toEqual([
        'search_restaurants',
        'ask',
      ]);
      expect((await a.chat('pehla wala add karo')).review.stage).toBe(0);
    });
    it('rejects a provider tool other than search or clarification', async () => {
      const a = await account();
      provider.mockResolvedValueOnce(
        Response.json({
          choices: [
            {
              message: {
                tool_calls: [{ type: 'function', function: { name: 'place_order', arguments: '{}' } }],
              },
            },
          ],
        }),
      );
      const r = await a.backup('Order a dosa');
      expect(r.events.map((e: any) => e.tool)).toEqual(['view_cart']);
      expect((await a.get('/api/orders')).body.orders).toEqual([]);
    });
    it('keeps model-disabled runs and calls without backup opt-in away from Sarvam', async () => {
      const a = await account();
      const r = await a
        .post('/api/chat', { message: 'Order a dosa' })
        .set('X-Twiggy-No-Model', '1')
        .set('X-Twiggy-Allow-Backup', '1');
      expect(r.body.usage.calls).toBe(0);
      expect(generate).not.toHaveBeenCalled();
      expect((await a.chat('Order a dosa')).usage.calls).toBe(1);
      expect(provider).not.toHaveBeenCalled();
    });
  },
);

describe('Hinglish through the ordinary MCP controller', { timeout: 90000 }, () => {
  it('applies the full budget and labels to later edits, never treats a correction as consent', async () => {
    const a = await account(900);
    const result = await a.chat('₹300 ke andar spicy veg chahiye, peanut nahi');
    expect(result.choices.length).toBeGreaterThan(0);
    for (const d of result.choices) {
      expect(d.price).toBeLessThan(300);
      expect(d.spice_level).toBeGreaterThanOrEqual(3);
      expect(d.allergens).not.toContain('peanut');
      expect(d.veg_type).toBe('veg');
    }
    const selected = await a.chat('Pehla wala add karo');
    expect(selected.cart.constraints).toMatchObject({ veg: true, allergens: ['peanut'], max_total: 299 });
    const correction = await a.chat('haan, lekin do kar do', selected.review.turn);
    expect(correction.order_id).toBeUndefined();
    expect(correction.cart.lines[0].quantity).toBe(selected.cart.total * 2 <= 299 ? 2 : 1);
    expect((await a.get('/api/orders')).body.orders).toHaveLength(0);
    const decline = await a.chat('nahi');
    expect(decline.review).toBeNull();
    expect((await a.chat('haan')).order_id).toBeUndefined();
    expect(generate).not.toHaveBeenCalled();
  });
  it('keeps multiple exclusions and never interprets a question as approval', async () => {
    const a = await account();
    const result = await a.chat('spicy veg dikhao, dairy aur peanut nahi');
    expect(result.choices.length).toBeGreaterThan(0);
    const selected = await a.chat('Pehla wala add karo');
    expect(selected.cart.constraints.allergens.sort()).toEqual(['dairy', 'peanut']);
    expect((await a.chat('haan?', selected.review.turn)).review).toBeNull();
    expect((await a.get('/api/orders')).body.orders).toHaveLength(0);
    expect((await a.chat('kiwi aur peanut nahi chahiye')).error).toBe('clarify');
    expect(generate).not.toHaveBeenCalled();
  });
  it('handles the spoken phrase, refuses over-budget edits, and waits for a fresh review', async () => {
    const a = await account(500);
    const result = await a.chat(
      'Bhai, teen sau rupaye ke andar kuch spicy vegetarian khana dikhao. Peanuts nahi chahiye.',
    );
    expect(result.choices.length).toBeGreaterThan(0);
    await a.chat('Masala dosa dikhao');
    const add = await a.chat('pehla wala add karo');
    expect(add.cart.total).toBe(272);
    const edit = await a.chat('do kar do');
    expect(edit.error).toBe('over_budget');
    expect(edit.cart.total).toBe(272);
    expect(edit.review).toBeNull();
    expect((await a.chat('haan')).order_id).toBeUndefined();
    const again = await a.chat('cart dikhao');
    const done = await a.chat('haan, confirm karo', again.review.turn);
    expect(done.order_id).toMatch(/^TG-/);
    expect((await a.get('/api/orders')).body.orders).toHaveLength(1);
    expect(generate).not.toHaveBeenCalled();
  });
  it('handles a permitted edit and clarifies an unknown exclusion', async () => {
    const a = await account(900);
    await a.add('D0001');
    expect((await a.chat('do kar do')).cart.total).toBe(686);
    const unknown = await a.chat('kiwi nahi chahiye');
    expect(unknown.error).toBe('clarify');
    expect(unknown.review).toBeNull();
    expect((await a.get('/api/orders')).body.orders).toEqual([]);
    expect(generate).not.toHaveBeenCalled();
  });
});

describe('Suggestions through MCP', { timeout: 90000 }, () => {
  it('uses Indian meal times and actual eligible options', async () => {
    expect(mealWindow(new Date('2026-12-21T23:30:00Z')).meal).toBe('Breakfast');
    expect(mealWindow(new Date('2026-12-22T05:30:00Z')).meal).toBe('Lunch');
    expect(mealWindow(new Date('2026-12-22T10:30:00Z')).meal).toBe('Evening snacks');
    expect(mealWindow(new Date('2026-12-22T13:30:00Z')).meal).toBe('Dinner');
    expect(mealWindow(new Date('2026-12-22T17:30:00Z')).meal).toBe('Late-night picks');
    const a = await account(300);
    const r = await a.chat('Ideas for now');
    expect(r.choices.length).toBeGreaterThan(0);
    expect(r.choices.every((d: any) => d.price <= 300 && d.veg_type === 'veg')).toBe(true);
    expect(r.cart.lines).toEqual([]);
    expect(r.reply).toContain(mealWindow().meal);
    expect(r.usage.calls).toBe(0);
  });
  it('revalidates favourites, separates users and never automatically reorders', async () => {
    const a = await account(),
      b = await account();
    await a.add('D0001');
    const preview = await a.chat('Review order');
    const order = await a.chat('yes', preview.review.turn);
    expect((await a.chat('My usual')).choices).toBeUndefined();
    await store.query("UPDATE orders SET created_at=now()-interval '4 minutes' WHERE id=$1", [
      order.order_id,
    ]);
    await a.get('/api/orders/' + order.order_id).expect(200);
    expect((await b.chat('My usual')).choices).toBeUndefined();
    const recommended = await a.chat('Order my usual');
    expect(recommended.choices).toMatchObject([{ id: 'D0001', price: 343 }]);
    expect(recommended.cart.lines).toEqual([]);
    expect(recommended.review).toBeNull();
    expect((await a.get('/api/orders')).body.orders).toHaveLength(1);
    await a.chat('Show food under ₹200');
    expect((await a.chat('My usual')).choices).toBeUndefined();
    expect(generate).not.toHaveBeenCalled();
  });
});

describe('Voice allowance and safe errors', { timeout: 90000 }, () => {
  it('counts two attempts, blocks a third recording or playback and never bills a status check', async () => {
    const status = async () => (await request(app).get('/api/voice/status').expect(200)).body;
    const a = await account();
    const initial = await status();
    const limit = initial.limit - initial.remaining + 2;
    vi.stubEnv('SARVAM_MAX_REQUESTS', String(limit));
    expect(await status()).toEqual({ enabled: true, remaining: 2, limit });
    provider.mockResolvedValueOnce(Response.json({ transcript: 'Biryani' }));
    await a.transcribe().expect(200);
    expect(await status()).toEqual({ enabled: true, remaining: 1, limit });
    provider.mockResolvedValueOnce(new Response('secret', { status: 403 }));
    expect((await a.transcribe().expect(503)).body).toEqual({
      error: 'provider_access',
      providerStatus: 403,
    });
    expect(await status()).toEqual({ enabled: false, remaining: 0, limit, reason: 'request_limit' });
    expect((await a.transcribe().expect(503)).body).toEqual({ error: 'request_limit' });
    expect((await a.post('/api/voice/speak', { reply: 'sample' }).expect(503)).body).toEqual({
      error: 'request_limit',
    });
    expect(provider).toHaveBeenCalledTimes(2);
  });
  it('distinguishes input, credits, rate limit, timeout and network failures without exposing data', async () => {
    const a = await account();
    for (const [status, error] of [
      [400, 'provider_input'],
      [402, 'credits_exhausted'],
      [429, 'rate_limited'],
      [504, 'provider_timeout'],
      [503, 'provider_unavailable'],
    ] as const) {
      provider.mockResolvedValueOnce(new Response('PRIVATE_TEST_DATA', { status }));
      expect((await a.transcribe()).body).toEqual({ error, providerStatus: status });
    }
    provider.mockRejectedValueOnce(new TypeError('PRIVATE_TEST_DATA'));
    expect((await a.transcribe()).body).toEqual({ error: 'provider_network' });
    expect(provider).toHaveBeenCalledTimes(6);
  });
});
