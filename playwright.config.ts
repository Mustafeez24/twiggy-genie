import { defineConfig } from '@playwright/test';
const baseURL = 'http://127.0.0.1:3199';
export default defineConfig({
  testDir: './tests/browser',
  outputDir: 'reports/browser',
  workers: 1,
  use: { baseURL, launchOptions: { executablePath: process.env.CHROMIUM_PATH } },
  webServer: {
    command: 'node dist/src/server-pg.js',
    url: baseURL + '/api/ready',
    reuseExistingServer: false,
    env: {
      NODE_ENV: 'production',
      PORT: '3199',
      GOOGLE_API_KEY: '',
      GEMINI_API_KEY: '',
      SARVAM_API_KEY: '',
      SARVAM_MAX_REQUESTS: '0',
    },
  },
});
