import { it, expect, beforeAll, afterAll, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import * as store from './guard-store.js';
import { app } from './http-fixture.js';
vi.mock('../src/db.js', () => import('./guard-store.js'));

const path = '/api/voice/gemini/transcribe';
const clip = Buffer.from('1a45dfa39f4286810142f7810142f2', 'hex');
let bearer = '';
const post = (body = clip, type = 'audio/webm;codecs=opus') =>
  request(app).post(path).set('Authorization', bearer).set('Content-Type', type).send(body);
const status = async () => (await request(app).get('/api/voice/status').expect(200)).body;
const provider = vi.fn();
const realFetch = globalThis.fetch;
function response(value: unknown) {
  return Response.json({
    status: 'completed',
    steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(value) }] }],
  });
}
beforeAll(async () => {
  await store.initialize();
  const session = await request(app)
    .post('/api/eval/token')
    .send({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 })
    .expect(200);
  bearer = 'Bearer ' + session.body.token;
}, 60000);
afterAll(() => store.dispose(), 30000);
beforeEach(() => {
  vi.stubEnv('GEMINI_API_KEY', 'voice-fixture');
  vi.stubEnv('GOOGLE_API_KEY', 'secondary-fixture');
  vi.stubEnv('GEMINI_VOICE_ENABLED', 'true');
  vi.stubEnv('GEMINI_VOICE_MODEL', 'gemini-test');
  vi.stubEnv('GEMINI_VOICE_MAX_REQUESTS', '100');
  provider.mockReset();
  vi.stubGlobal('fetch', (url: string | URL | Request, options?: RequestInit) => {
    const target = new URL(url instanceof Request ? url.url : String(url));
    if (target.hostname === '127.0.0.1') return realFetch(url, options);
    return provider(target.href, options);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('requires auth, an explicit opt-in, key, model, quota and online mode', async () => {
  await request(app).post(path).expect(401);
  for (const [name, value] of [
    ['TWIGGY_NO_MODEL', '1'],
    ['GEMINI_VOICE_ENABLED', 'false'],
    ['GEMINI_VOICE_MAX_REQUESTS', '0'],
    ['GEMINI_VOICE_MODEL', 'invalid'],
  ]) {
    const old = process.env[name];
    vi.stubEnv(name, value);
    expect(await status()).toEqual({ enabled: false });
    await post().expect(503);
    vi.stubEnv(name, old);
  }
  vi.stubEnv('GEMINI_API_KEY', '');
  vi.stubEnv('GOOGLE_API_KEY', '');
  await post().expect(503);
  expect(provider).not.toHaveBeenCalled();
});
it('checks audio type, header and size before contacting Google', async () => {
  await post(clip, 'image/png').expect(415);
  await post(Buffer.from('invalid')).expect(400);
  await post(Buffer.alloc(1048577)).expect(413);
  expect(provider).not.toHaveBeenCalled();
});
it('returns only a draft, even with an active preview and a spoken yes', async () => {
  const chat = (message: string, review?: string) =>
    request(app).post('/api/chat').set('Authorization', bearer).send({ message, review });
  await chat('Show masala dosa').expect(200);
  const { body } = await chat('Add first').expect(200);
  expect(body.review.turn).toBeTruthy();
  provider.mockResolvedValueOnce(response({ transcript: ' yes ' }));
  await post().expect(200, { transcript: 'yes' });
  const [url, init] = provider.mock.calls[0];
  expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
  expect(init.headers['x-goog-api-key']).toBe('voice-fixture');
  const payload = JSON.parse(init.body);
  expect(payload).toMatchObject({ store: false, model: 'gemini-test' });
  expect(payload.input[1]).toEqual({ type: 'audio', mime_type: 'audio/webm', data: clip.toString('base64') });
  expect(payload.tools).toBeUndefined();
  expect(init.body).not.toContain(body.review.turn);
  expect((await store.query('select count(*) from orders')).rows[0].count).toBe('0');
  const history = await request(app).get('/api/chat/history').set('Authorization', bearer);
  expect(history.body.review.turn).toBe(body.review.turn);
  await chat('yes', body.review.turn).expect(200);
  expect((await store.query('select count(*) from orders')).rows[0].count).toBe('1');
});
it('supports GOOGLE_API_KEY and filters malformed or instruction-bearing response fields', async () => {
  vi.stubEnv('GEMINI_API_KEY', '');
  provider.mockResolvedValueOnce(response({ transcript: 'yes', tool: 'place_order' }));
  await post().expect(422);
  expect(provider.mock.calls[0][1].headers['x-goog-api-key']).toBe('secondary-fixture');
  expect(JSON.stringify(await status())).not.toContain('fixture');
});
it('never forwards raw errors or retries, and counts failed requests', async () => {
  const before = (await status()).gemini;
  provider.mockResolvedValueOnce(new Response('private response', { status: 429 }));
  await post().expect(429, { error: 'rate_limited' });
  expect(provider).toHaveBeenCalledTimes(1);
  expect((await status()).gemini.remaining).toBe(before.remaining - 1);
  vi.stubEnv('GEMINI_VOICE_MAX_REQUESTS', String(before.limit - before.remaining + 1));
  await post().expect(429, { error: 'request_limit' });
  expect(provider).toHaveBeenCalledTimes(1);
});
