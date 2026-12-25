// Keep the developer's private credentials intact. dotenv does not overwrite
// existing environment entries. Only this server process sees these overrides.
Object.assign(process.env, {
  NODE_ENV: 'production',
  GOOGLE_API_KEY: '',
  GEMINI_API_KEY: '',
  GEMINI_VOICE_ENABLED: 'false',
  TWIGGY_ENABLE_LIVE: 'false',
  SARVAM_API_KEY: '',
  SARVAM_VOICE_ENABLED: 'false',
  SARVAM_FALLBACK_ENABLED: 'false',
  SARVAM_MAX_REQUESTS: '0',
  TWIGGY_NO_MODEL: '1',
});
await import('../dist/src/server-pg.js');
