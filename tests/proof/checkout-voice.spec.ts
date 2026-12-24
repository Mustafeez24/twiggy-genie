import { expect, test } from '@playwright/test';

// Release-only checks use a running build. Neither needs a cloud voice or model key.
test('private session requires two approvals for eight dosas and supports cancellation', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/');
  await button('Try demo').click();
  await page.getByLabel('Account settings').click();
  await page.getByLabel('Budget').fill('3000');
  await page.getByText('Save preferences').click();
  await expect(page.locator('aside')).toContainText('₹3000');
  const input = page.getByLabel('Message Genie');
  await input.fill('Show masala dosa');
  await input.press('Enter');
  await expect(page.locator('.result').first()).toContainText('₹272');
  await input.fill('make first 8');
  await input.press('Enter');
  await button('Continue to second review · ₹2176').click();
  const tracker = page.getByRole('region', { name: 'Order tracking' });
  await expect(button('Confirm again · ₹2176')).toBeEnabled();
  await expect(tracker).toHaveCount(0);
  await expect(page.locator('aside')).toContainText('₹2176');
  await button('Confirm again · ₹2176').click();
  await expect(tracker).toBeVisible();
  await button('Cancel order').click();
  await button('Confirm cancellation').click();
  await expect(tracker.getByRole('status')).toHaveText('Cancelled');
});

test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
  serviceWorkers: 'block',
});
test('private session records through getUserMedia and keeps a Gemini yes as a draft', async ({ page }) => {
  let clips = 0;
  let chatRequests = 0;
  await page.addInitScript(() => {
    for (const key of ['SpeechRecognition', 'webkitSpeechRecognition'])
      Object.defineProperty(window, key, { value: undefined, configurable: true });
  });
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/api/chat') chatRequests++;
  });
  // Intercept every voice endpoint. Never forward recordings or contact a provider.
  await page.route('**/api/voice/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === '/api/voice/status' && req.method() === 'GET') {
      return route.fulfill({
        json: { enabled: true, gemini: { enabled: true, remaining: 1, limit: 1 }, sarvam: { enabled: false } },
      });
    }
    if (path !== '/api/voice/gemini/transcribe' || req.method() !== 'POST') return route.abort();
    clips++;
    expect(req.postDataBuffer()?.readUInt32BE(0)).toBe(0x1a45dfa3);
    expect(req.postDataBuffer()!.length).toBeGreaterThan(100);
    return route.fulfill({ json: { transcript: 'yes' } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Try demo' }).click();
  await page.getByRole('button', { name: 'Voice input' }).click();
  await page.getByRole('button', { name: 'Record with Gemini' }).click();
  await page.getByRole('button', { name: /Stop recording · [1-9]/ }).click();
  await expect(page.getByLabel('Your transcript')).toHaveValue('yes');
  await page.getByRole('button', { name: 'Use draft' }).click();
  await expect(page.getByLabel('Message Genie')).toHaveValue('yes');
  expect(clips).toBe(1);
  expect(chatRequests).toBe(0);
  await expect(page.locator('.tracker')).toHaveCount(0);
});
