import { defineConfig } from '@playwright/test';

// This config never starts a server. Use the exact origin of your own deployment.
const origin = new URL(process.env.PUBLIC_BASE_URL || 'http://127.0.0.1:3000');
if (
  origin.username ||
  origin.password ||
  origin.pathname !== '/' ||
  origin.hash ||
  origin.search ||
  !(
    origin.protocol === 'https:' ||
    (origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
  )
)
  throw Error('Choose a local or HTTPS web origin.');

export default defineConfig({
  testDir: './tests',
  outputDir: 'reports/release-browser',
  testMatch: [
    'account.spec.ts',
    'voice.spec.ts',
    'history.spec.ts',
    'browser-speech.spec.ts',
    'tracking.spec.ts',
    'checkout-voice.spec.ts',
  ],
  grep: /(?:private session|checkout and consent at|register, edit budget|Hinglish works with all providers off|missing dosa varieties|a restaurant switch is explicit|Hinglish voice browsing|clean browser opens|drafts use the ordinary preview|explicit Gemini recording after|delivery progresses through all five)/,
  workers: 1,
  timeout: 180000,
  expect: { timeout: 30000 },
  use: {
    baseURL: origin.origin,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    extraHTTPHeaders: { 'X-Twiggy-No-Model': '1' },
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
});
