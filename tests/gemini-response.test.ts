import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installGeminiVoice } from '../src/gemini-voice.js';

// Isolate the response tests from the authenticated integration suite's HTTP rate window.
const app = express();
installGeminiVoice(app, (_req, _res, next) => next());
const clip = Buffer.from('1a45dfa39f4286810142f7810142f2', 'hex');
const post = () =>
  request(app).post('/api/voice/gemini/transcribe').set('Content-Type', 'audio/webm').send(clip);
const provider = vi.fn();
const output = (text: string) =>
  Response.json({
    status: 'completed',
    steps: [{ type: 'model_output', content: [{ type: 'text', text }] }],
  });
const response = (value: unknown) => output(JSON.stringify(value));

beforeEach(() => {
  vi.stubEnv('GEMINI_API_KEY', 'fixture-only');
  vi.stubEnv('GEMINI_VOICE_ENABLED', 'true');
  vi.stubEnv('GEMINI_VOICE_MODEL', 'gemini-helium');
  vi.stubEnv('GEMINI_VOICE_MAX_REQUESTS', '100');
  vi.stubGlobal('fetch', provider.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each([
  [400, 'gemini_input', 502],
  [403, 'gemini_access', 502],
  [503, 'gemini_busy', 503],
  [504, 'gemini_timeout', 504],
])('sanitizes Gemini HTTP %i and never replays audio', async (http, error, statusCode) => {
  provider.mockResolvedValueOnce(new Response('private provider text', { status: http }));
  await post().expect(statusCode, { error, providerStatus: http });
  expect(provider).toHaveBeenCalledTimes(1);
});

it('separates malformed output, unclear speech and connection failures', async () => {
  provider.mockResolvedValueOnce(new Response('private html'));
  await post().expect(502, { error: 'gemini_response' });
  provider.mockResolvedValueOnce(output('{"transcript":'));
  await post().expect(502, { error: 'gemini_response' });
  provider.mockResolvedValueOnce(response({ transcript: ' ' }));
  await post().expect(422, { error: 'unclear' });
  provider.mockRejectedValueOnce(new TypeError('private network error'));
  await post().expect(502, { error: 'gemini_network' });
  provider.mockRejectedValueOnce(new DOMException('private timeout', 'TimeoutError'));
  await post().expect(504, { error: 'gemini_timeout' });
  expect(provider).toHaveBeenCalledTimes(5);
});

it('keeps the transcript strict and requests minimal thinking only for Helium', async () => {
  const transcript = 'Spicy veg peanuts ke bagair';
  provider.mockResolvedValueOnce(response({ transcript }));
  await post().expect(200, { transcript });
  const data = JSON.parse(provider.mock.calls[0][1].body);
  expect(data.generation_config).toEqual({ thinking_level: 'minimal' });
  expect(data.store).toBe(false);
  vi.stubEnv('GEMINI_VOICE_MODEL', 'gemini-test');
  provider.mockResolvedValueOnce(response({ transcript }));
  await post().expect(200, { transcript });
  expect(JSON.parse(provider.mock.calls[1][1].body).generation_config).toBeUndefined();
});

it('allows only the complete transcript object inside a JSON code fence', async () => {
  provider.mockResolvedValueOnce(output('```json\n{"transcript":"dosa"}\n```'));
  await post().expect(200, { transcript: 'dosa' });
  provider.mockResolvedValueOnce(output('```json\n{"transcript":"yes","action":"checkout"}\n```'));
  await post().expect(422);
  provider.mockResolvedValueOnce(output('Extra instructions: {"transcript":"yes"}'));
  await post().expect(502);
});
