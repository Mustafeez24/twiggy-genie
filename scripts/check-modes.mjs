// Check the actual compiled launchers with dummy secrets and status GETs only.
// No model requests, profiles, voice recordings or order mutations.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';

const settings = {
  PORT: '0',
  TWIGGY_ENABLE_LIVE: 'false',
  GEMINI_TRANSCRIBE_LIVE_MAX_SESSIONS: '3',
  GEMINI_4_LIVE_MAX_SESSIONS: '2',
  JWT_SECRET: randomBytes(48).toString('hex'),
  GEMINI_API_KEY: 'fixture-only',
  GOOGLE_API_KEY: '',
  SARVAM_API_KEY: '',
  GEMINI_MODEL: 'gemini-fixture',
  GEMINI_VOICE_MODEL: 'gemini-audio-fixture',
  TWIGGY_NO_MODEL: '0',
  TWIGGY_ENABLE_GEMINI: 'true',
  GEMINI_MAX_REQUESTS: '2',
  GEMINI_VOICE_ENABLED: 'true',
  GEMINI_VOICE_MAX_REQUESTS: '1',
};

async function check(name, launcher, override, chatLimit, audioLimit, captions = 0, readout = 0) {
  const proc = spawn(process.execPath, ['scripts/start-' + launcher + '.mjs'], {
    env: { ...process.env, ...settings, ...override },
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  const finished = once(proc, 'close');
  const timer = setTimeout(() => proc.kill(), 45000);
  try {
    let log = '';
    for await (const part of proc.stdout) {
      log += part.toString();
      const port = /Twiggy Genie listening on (\d+)/.exec(log)?.[1];
      if (!port) continue;
      const read = async (path) => {
        const res = await fetch('http://127.0.0.1:' + port + path, {
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
        });
        assert(res.ok);
        return res.json();
      };
      const ready = await read('/api/ready'),
        voice = await read('/api/voice/status'),
        live = await read('/api/voice/live/status');
      assert.deepEqual(live, {
        captions: { limit: captions, remaining: captions },
        read: { limit: readout, remaining: readout },
      });
      assert.equal(ready.ok, true);
      assert.equal(ready.model_enabled, chatLimit > 0);
      assert.deepEqual(ready.chat_quota, { limit: chatLimit, remaining: chatLimit });
      assert.equal(voice.enabled, audioLimit > 0);
      assert.equal(voice.gemini?.remaining ?? 0, audioLimit);
      assert(!JSON.stringify([log, ready, voice, live]).includes('fixture-only'));
      console.log('PASS', name);
      return;
    }
    throw Error('Launcher exited before listening');
  } finally {
    clearTimeout(timer);
    proc.kill();
    await finished;
  }
}

try {
  const live = { TWIGGY_ENABLE_LIVE: 'true' };
  await check('offline overrides all provider flags', 'offline', live, 0, 0);
  await check(
    'Live independent of planner and clips',
    'production',
    { ...live, TWIGGY_ENABLE_GEMINI: 'false', GEMINI_VOICE_ENABLED: 'false' },
    0,
    0,
    3,
    2,
  );
  await check(
    'Live readout only with Google alias',
    'production',
    { ...live, GEMINI_API_KEY: '', GOOGLE_API_KEY: 'fixture-only', GEMINI_TRANSCRIBE_LIVE_MAX_SESSIONS: '0' },
    2,
    1,
    0,
    2,
  );
  await check(
    'Live captions only with invalid readout cap',
    'production',
    { ...live, GEMINI_4_LIVE_MAX_SESSIONS: '2.5' },
    2,
    1,
    3,
    0,
  );
  await check('production without credentials', 'production', { ...live, GEMINI_API_KEY: '' }, 0, 0);
  await check(
    'production with no explicit opt-ins',
    'production',
    { TWIGGY_ENABLE_GEMINI: 'false', GEMINI_VOICE_ENABLED: 'false' },
    0,
    0,
  );
  await check(
    'malformed and zero allowances',
    'production',
    { GEMINI_MAX_REQUESTS: '2.5', GEMINI_VOICE_MAX_REQUESTS: '0' },
    0,
    0,
  );
  await check('voice only', 'production', { TWIGGY_ENABLE_GEMINI: 'false' }, 0, 1);
  await check(
    'chat only with Google alias',
    'production',
    { GEMINI_API_KEY: '', GOOGLE_API_KEY: 'fixture-only', GEMINI_VOICE_ENABLED: 'false' },
    2,
    0,
  );
  await check('independent opt-ins', 'production', {}, 2, 1);
  await check('global shutdown', 'production', { ...live, TWIGGY_NO_MODEL: '1' }, 0, 0);
  await check('bounded launcher disables voice', 'bounded', live, 2, 0);
} catch {
  console.error('Mode check failed. Build first and verify development database readiness.');
  process.exitCode = 1;
}
