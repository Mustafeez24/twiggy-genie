import { test, expect, type Page } from '@playwright/test';

// Exercise Chromium's real getUserMedia/AudioWorklet and Web Audio paths with
// synthetic microphone input. No Google connection or audio from the tester.
test.use({
  launchOptions: {
    executablePath: process.env.CHROMIUM_PATH,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});

async function setup(page: Page, text: string) {
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  const actions: string[] = [];
  const turns: unknown[] = [];
  let frames = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/chat') turns.push(r.postDataJSON());
  });
  await page.route('**/api/voice/live/status', (r) =>
    r.fulfill({ json: { captions: { limit: 3, remaining: 3 }, read: { limit: 2, remaining: 2 } } }),
  );
  await page.route('**/api/voice/live/ticket', (r) => {
    expect(r.request().headers().authorization).toMatch(/^Bearer /);
    const mode = r.request().postDataJSON().mode;
    actions.push(mode);
    return r.fulfill({ json: { ticket: mode } });
  });
  await page.routeWebSocket('**/api/voice/live', (socket) => {
    socket.onMessage((data) => {
      if (data === 'captions') socket.send(JSON.stringify({ ready: true }));
      else if (data === 'read') {
        socket.send(JSON.stringify({ ready: true }));
        socket.send(Buffer.alloc(24000, 1));
        socket.send(JSON.stringify({ done: true }));
      } else if (data === 'stop') {
        if (text) socket.send(JSON.stringify({ transcript: text }));
        else socket.send(JSON.stringify({ error: 'unavailable' }));
      } else if (Buffer.isBuffer(data) && data.length === 3200) {
        if (++frames === 1) socket.send(JSON.stringify({ partial: 'Show pav bhaji' }));
      }
    });
  });
  await page.goto('/');
  await btn('Voice input').click();
  await btn('Transcribe Live 1').click();
  await btn('Start live captions').click();
  await expect(page.locator('.liveCaption')).toContainText('Show pav bhaji');
  expect(turns).toEqual([]);
  expect(frames).toBeGreaterThan(0);
  return { actions, turns, btn };
}

test('only the final search reaches MCP once and Gemini 4 audio cannot send a turn', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { actions, turns, btn } = await setup(page, 'Show masala dosa');
  await btn('Stop listening').click();
  await expect(page.locator('.result').first()).toContainText('Masala Dosa');
  await btn('Gemini 4 Live').click();
  await expect(btn('Stop Live')).toBeVisible();
  await expect(btn('Gemini 4 Live')).toBeEnabled();
  expect(turns).toEqual([{ message: 'Show masala dosa', voiceSearch: true }]);
  expect(actions).toEqual(['captions', 'read']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('spoken consent stays a draft even with automatic search enabled', async ({ page }) => {
  const { actions, turns, btn } = await setup(page, 'yes');
  await btn('Stop listening').click();
  await expect(page.getByLabel('Your transcript')).toHaveValue('yes');
  await btn('Use draft').click();
  await expect(page.getByLabel('Message Genie')).toHaveValue('yes');
  expect(turns).toEqual([]);
  expect(actions).toEqual(['captions']);
});

test('provider failure discards the interim result without retrying', async ({ page }) => {
  const { actions, turns, btn } = await setup(page, '');
  await btn('Stop listening').click();
  await expect(page.locator('.voicePane [role="alert"]')).toContainText('Live audio stopped');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Message Genie')).toBeEnabled();
  expect(turns).toEqual([]);
  expect(actions).toEqual(['captions']);
});

test('closing an active session never sends the partial', async ({ page }) => {
  const { actions, turns } = await setup(page, 'Show noodles');
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Message Genie')).toBeEnabled();
  expect(actions).toEqual(['captions']);
  expect(turns).toEqual([]);
});
