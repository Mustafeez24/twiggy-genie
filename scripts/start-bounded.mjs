// Optional, manual opt-in after checking quota. Transcription stays disabled.
import 'dotenv/config';
const env = process.env;
if (
  env.TWIGGY_ENABLE_GEMINI !== 'true' ||
  !(env.GEMINI_API_KEY?.trim() || env.GOOGLE_API_KEY?.trim()) ||
  !/^gemini-[a-z0-9._-]+$/i.test(env.GEMINI_MODEL ?? '') ||
  !/^[1-9]\d{0,4}$/.test(env.GEMINI_MAX_REQUESTS ?? '') ||
  env.TWIGGY_NO_MODEL === '1'
) {
  console.error('No model started. Confirm opt-in, model, key and request allowance privately.');
  process.exit(1);
}
Object.assign(env, {
  NODE_ENV: 'production',
  GEMINI_VOICE_ENABLED: 'false',
  TWIGGY_ENABLE_LIVE: 'false',
  SARVAM_API_KEY: '',
  SARVAM_VOICE_ENABLED: 'false',
  SARVAM_FALLBACK_ENABLED: 'false',
  SARVAM_MAX_REQUESTS: '0',
});
await import('../dist/src/server-pg.js');
