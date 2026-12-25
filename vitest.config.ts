import 'dotenv/config';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Keep laptop provider credentials and limits out of integration tests.
    env: {
      GOOGLE_API_KEY: '',
      GEMINI_API_KEY: '',
      GEMINI_VOICE_ENABLED: 'false',
      TWIGGY_ENABLE_LIVE: 'false',
      SARVAM_API_KEY: '',
      TWIGGY_NO_MODEL: '0',
      TWIGGY_ENABLE_GEMINI: 'false',
      GEMINI_MAX_REQUESTS: '100',
      GEMINI_MODEL: 'gemini-4-hydrogen',
      SARVAM_VOICE_ENABLED: 'false',
      SARVAM_FALLBACK_ENABLED: 'false',
      SARVAM_MAX_REQUESTS: '0',
    },
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules', 'dist'],
    // Multi-turn tests make several real HTTP and PostgreSQL round trips.
    testTimeout: process.env.CI ? 15000 : 60000,
  },
});
