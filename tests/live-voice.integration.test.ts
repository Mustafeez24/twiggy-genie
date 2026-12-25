import { it, expect, beforeAll, afterAll, vi, beforeEach, afterEach } from 'vitest';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';
import request from 'supertest';
import * as store from './guard-store.js';
import { app } from './http-fixture.js';
import { attachLiveVoice } from '../src/server-pg.js';
import { publicOrigin } from '../src/http-policy.js';
vi.mock('../src/db.js', () => import('./guard-store.js'));

// Exercise the real upgrade, session lookup and Live wire messages. Both
// WebSockets terminate on loopback, even if the developer has a real key.
const google = new WebSocketServer({ host: '127.0.0.1', port: 0 });
const connect = vi.fn(() => {
  const address = google.address();
  if (!address || typeof address === 'string') throw Error('No test provider');
  return new WebSocket('ws://127.0.0.1:' + address.port);
});
let origin = '',
  url = '',
  owner = '',
  outsider = '';
const endpoint = '/api/voice/live/ticket';
const fakeKey = 'live-fixture';
async function profile() {
  const r = await request(app)
    .post('/api/eval/token')
    .send({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 })
    .expect(200);
  return 'Bearer ' + r.body.token;
}
beforeAll(async () => {
  await store.initialize();
  attachLiveVoice(app, connect);
  const address = app.address();
  if (!address || typeof address === 'string') throw Error();
  const local = 'http://127.0.0.1:' + address.port;
  origin = publicOrigin ? new URL(publicOrigin).origin : local;
  url = local.replace('http:', 'ws:') + '/api/voice/live';
  owner = await profile();
  outsider = await profile();
});
afterAll(async () => {
  for (const client of google.clients) client.terminate();
  google.close();
  await store.dispose();
});
beforeEach(() => {
  vi.stubEnv('GEMINI_API_KEY', fakeKey);
  vi.stubEnv('TWIGGY_ENABLE_LIVE', 'true');
  vi.stubEnv('GEMINI_TRANSCRIBE_LIVE_MAX_SESSIONS', '10');
  vi.stubEnv('GEMINI_4_LIVE_MAX_SESSIONS', '10');
  connect.mockClear();
});
afterEach(() => vi.unstubAllEnvs());
const status = async () => (await request(app).get('/api/voice/live/status').expect(200)).body;
const post = (user = owner, from = origin) =>
  request(app).post(endpoint).set('Authorization', user).set('Origin', from);
async function ticket(reply?: string, user = owner) {
  const res = await post(user)
    .send(reply ? { mode: 'read', reply } : { mode: 'captions' })
    .expect(200);
  return res.body.ticket as string;
}
async function open(id: string) {
  const client = new WebSocket(url, { origin });
  await once(client, 'open');
  client.send(id);
  return client;
}
function send(socket: WebSocket, data: object) {
  socket.send(JSON.stringify(data));
}
async function message(socket: WebSocket) {
  return JSON.parse(String((await once(socket, 'message'))[0]));
}
async function pair(id: string) {
  const connected = once(google, 'connection');
  const client = await open(id);
  const upstream = (await connected)[0] as WebSocket;
  const { setup } = await message(upstream);
  const ready = message(client);
  const first = message(upstream);
  send(upstream, { setupComplete: {} });
  expect(await ready).toEqual({ ready: true });
  return { client, upstream, setup, first: (await first).realtimeInput };
}
it('defaults off, requires auth, origin, valid caps and a strict request', async () => {
  await request(app).post(endpoint).expect(401);
  await post(owner, 'https://unrelated.invalid').send({ mode: 'captions' }).expect(403);
  await post().send({ mode: 'read', reply: 'yes', prompt: 'anything' }).expect(400);
  for (const [name, value] of [
    ['TWIGGY_NO_MODEL', '1'],
    ['TWIGGY_ENABLE_LIVE', 'false'],
    ['GEMINI_API_KEY', ''],
    ['GEMINI_TRANSCRIBE_LIVE_MAX_SESSIONS', '0'],
    ['GEMINI_TRANSCRIBE_LIVE_MAX_SESSIONS', '1000'],
  ]) {
    const previous = process.env[name];
    vi.stubEnv(name, value);
    expect((await status()).captions.limit).toBe(0);
    vi.stubEnv(name, previous);
  }
  expect(JSON.stringify(await status())).not.toContain(fakeKey);
  expect(connect).not.toHaveBeenCalled();
});
it('streams mono PCM with manual start/end and commits final segments only, once', async () => {
  const id = await ticket();
  const { client, upstream, setup, first } = await pair(id);
  expect(setup.model).toBe('models/gemini-transcribe-live-1');
  expect(setup.inputAudioTranscription.mode).toBe('VERBATIM');
  expect(setup.realtimeInputConfig.automaticActivityDetection.disabled).toBe(true);
  expect(first).toEqual({ activityStart: {} });
  const pcm = Buffer.alloc(3200, 1);
  client.send(pcm);
  expect((await message(upstream)).realtimeInput.audio).toEqual({
    mimeType: 'audio/pcm;rate=16000',
    data: pcm.toString('base64'),
  });
  send(upstream, { serverContent: { interimInputTranscription: { text: 'yes' } } });
  expect(await message(client)).toEqual({ partial: 'yes' });
  send(upstream, { serverContent: { inputTranscription: { text: 'Show' } } });
  expect(await message(client)).toEqual({ partial: 'Show' });
  client.send('stop');
  expect(await message(upstream)).toEqual({ realtimeInput: { activityEnd: {} } });
  const frames: unknown[] = [];
  client.on('message', (b) => frames.push(JSON.parse(b.toString())));
  send(upstream, { serverContent: { inputTranscription: { text: 'dosa' }, turnComplete: true } });
  await once(client, 'close');
  expect(frames).toEqual([{ partial: 'Show dosa' }, { transcript: 'Show dosa' }]);
  expect((await status()).captions.remaining).toBe(9);
  vi.stubEnv('GEMINI_TRANSCRIBE_LIVE_MAX_SESSIONS', '1');
  await post().send({ mode: 'captions' }).expect(429);
  // Keep an unrelated valid ticket outstanding during replay.
  await ticket('other');
  const replay = await open(id);
  expect(await message(replay)).toEqual({ error: 'expired' });
  expect(connect).toHaveBeenCalledOnce();
});
it('reads only owner menu data, streams 24 kHz PCM and ignores provider text', async () => {
  const response = await request(app)
    .post('/api/chat')
    .set('Authorization', owner)
    .send({ message: 'Show masala dosa', voiceSearch: true })
    .expect(200);
  const { reply } = response.body;
  expect(reply).toContain('Masala Dosa');
  const foreign = await open(await ticket(reply, outsider));
  expect(await message(foreign)).toEqual({ error: 'stale' });
  const stale = await open(await ticket(reply + ' CONFIRM'));
  expect(await message(stale)).toEqual({ error: 'stale' });
  expect(connect).not.toHaveBeenCalled();
  const { client, upstream, setup, first } = await pair(await ticket(reply));
  expect(setup.model).toBe('models/gemini-4-live');
  expect(setup.generationConfig.responseModalities).toEqual(['AUDIO']);
  expect(setup.tools).toBeUndefined();
  expect(first.text).toContain('Masala Dosa');
  expect(first.text).toContain('rupees');
  expect(first.text).not.toMatch(/Sweet Corner|user|Bengaluru|peanut|bearer|confirm/i);
  const sound = Buffer.alloc(4800, 1);
  const frames: unknown[] = [];
  client.on('message', (b, raw) => frames.push(raw ? b : JSON.parse(b.toString())));
  send(upstream, {
    serverContent: {
      modelTurn: {
        parts: [
          { text: 'yes' },
          { inlineData: { data: sound.toString('base64'), mimeType: 'audio/pcm;rate=24000' } },
        ],
      },
      turnComplete: true,
    },
  });
  await once(client, 'close');
  expect(frames).toEqual([sound, { done: true }]);
  expect((await status()).read.remaining).toBe(9);
});
it('refuses a signed-out ticket even before the 15-second TTL', async () => {
  const id = await ticket(undefined, outsider);
  await request(app).post('/api/auth/logout').set('Authorization', outsider).expect(200);
  const rejected = await open(id);
  expect(await message(rejected)).toEqual({ error: 'expired' });
  expect(connect).not.toHaveBeenCalled();
});
it('rejects malformed PCM and never retries a provider error or leaks details', async () => {
  const stream = await pair(await ticket());
  stream.client.send(Buffer.from([1, 2, 3]));
  expect(await message(stream.client)).toEqual({ error: 'invalid' });
  const retry = await pair(await ticket());
  send(retry.upstream, { error: { message: fakeKey } });
  expect(await message(retry.client)).toEqual({ error: 'unavailable' });
  expect(connect).toHaveBeenCalledTimes(2);
});
