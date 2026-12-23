import { test, expect } from '@playwright/test';

test('Hinglish works with all providers off', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try Hinglish' }).click();
  const input = page.getByLabel('Message Genie');
  await expect(input).toHaveValue(/ke andar/);
  await input.press('Enter');
  await expect(page.locator('.result').first()).toBeVisible();
  await input.fill('pehla wala add karo');
  await input.press('Enter');
  await expect(page.locator('.approvals')).toBeVisible();
  await input.fill('nahi');
  await input.press('Enter');
  await expect(page.locator('.approvals')).toHaveCount(0);
  await expect(page.locator('.answer').last()).toContainText('Order नहीं हुआ');
});

// Exercise the existing Sarvam fallback even on browsers with native speech support.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    for (const key of ['SpeechRecognition', 'webkitSpeechRecognition', 'speechSynthesis'])
      Object.defineProperty(window, key, { value: undefined, configurable: true });
  });
});

for (const width of [390, 1360])
  test('Sarvam voice search, protected consent and audio controls at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 830 });
    await page.route('**/api/voice/status', (r) => r.fulfill({ json: { enabled: true } }));
    let clips = 0,
      reads = 0;
    await page.route('**/api/voice/transcribe**', (r) => {
      clips++;
      expect(r.request().headers()['content-type']).toContain('audio/webm');
      expect(r.request().headers().authorization?.startsWith('Bearer ')).toBe(true);
      return r.fulfill({ json: { transcript: clips === 1 ? 'masala dosa dikhao' : 'haan' } });
    });
    await page.route('**/api/voice/speak', (r) => {
      reads++;
      if (reads === 1) return r.fulfill({ status: 429, json: { error: 'rate_limited' } });
      // Three seconds of silent PCM to exercise the browser's real audio decoder.
      const wav = Buffer.alloc(44 + 96000);
      wav.write('RIFF', 0);
      wav.writeUInt32LE(wav.length - 8, 4);
      wav.write('WAVEfmt ', 8);
      wav.writeUInt32LE(16, 16);
      wav.writeUInt16LE(1, 20);
      wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(16000, 24);
      wav.writeUInt32LE(32000, 28);
      wav.writeUInt16LE(2, 32);
      wav.writeUInt16LE(16, 34);
      wav.write('data', 36);
      wav.writeUInt32LE(wav.length - 44, 40);
      return r.fulfill({ body: wav, contentType: 'audio/wav' });
    });
    await page.addInitScript(() => {
      const globals = window as any;
      globals.released = 0;
      Object.defineProperty(navigator, 'mediaDevices', {
        value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => globals.released++ }] }) },
      });
      globals.MediaRecorder = class {
        static isTypeSupported() {
          return true;
        }
        state = 'inactive';
        stream: any;
        ondataavailable: any;
        onstop: any;
        constructor(stream: any) {
          this.stream = stream;
        }
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['sample']) });
          this.onstop?.();
        }
      };
    });
    await page.goto('/');
    const btn = (name: string) => page.getByRole('button', { name, exact: true });
    const record = async () => {
      await btn('Voice input').click();
      if (width === 1360)
        await page.getByRole('checkbox', { name: 'Send food searches automatically' }).uncheck();
      await btn('Start recording').click();
      await page.getByRole('button', { name: /Stop recording/ }).click();
    };
    const input = page.getByLabel('Message Genie');
    await record();
    const transcript = page.getByLabel('Your transcript');
    if (width === 1360) {
      await expect(transcript).toHaveValue('masala dosa dikhao');
      await transcript.fill('Show masala dosa');
      await btn('Use draft').click();
      await expect(input).toHaveValue('Show masala dosa');
      await expect(page.locator('.mine')).toHaveCount(0);
      await input.press('Enter');
    } else {
      await expect(page.locator('.mine')).toHaveText('masala dosa dikhao');
    }
    await expect(page.locator('.result').first()).toBeVisible();
    await btn('Listen').click();
    await expect(page.getByText(/Too many voice requests/)).toBeVisible();
    expect(reads).toBe(1);
    await btn('Listen').click();
    await btn('Stop audio').click({ timeout: 5000 });
    await expect(btn('Listen')).toBeVisible();
    expect(reads).toBe(2);
    await page.locator('.result button').first().click();
    await expect(page.locator('.approvals')).toBeVisible();
    await record();
    await expect(transcript).toHaveValue('haan');
    await btn('Use draft').click();
    await expect(input).toHaveValue('haan');
    await expect(page.locator('.approvals')).toBeVisible();
    await expect(page.locator('.tracker')).toHaveCount(0);
    await input.fill('nahi');
    await input.press('Enter');
    await expect(page.locator('.answer').last()).toContainText('Order नहीं हुआ');
    await btn('Voice input').click();
    await btn('Start recording').click();
    await expect(page.getByRole('button', { name: /Stop recording/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(clips).toBe(2);
    expect(await page.evaluate(() => (window as any).released)).toBe(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

test('an exhausted server prevents recording or playback, even in an already open tab', async ({ page }) => {
  let remaining = 1,
    uploads = 0;
  await page.route('**/api/voice/status', (r) =>
    r.fulfill({
      json: {
        enabled: remaining > 0,
        limit: 2,
        remaining,
        reason: remaining ? undefined : 'request_limit',
      },
    }),
  );
  await page.route('**/api/voice/transcribe**', (r) => {
    uploads++;
    return r.abort();
  });
  await page.route('**/api/voice/speak', (r) => {
    uploads++;
    return r.abort();
  });
  await page.goto('/');
  const btn = (name: string) => page.getByRole('button', { name, exact: true });
  await btn('Show masala dosa').click();
  await expect(btn('Listen')).toBeVisible();
  remaining = 0;
  await btn('Listen').click();
  await expect(page.locator('.listenRow')).toContainText('used all its voice attempts');
  await btn('Voice input').click();
  await expect(page.locator('dialog')).toContainText('0 of 2');
  await expect(btn('Start recording')).toHaveCount(0);
  remaining = 1;
  await btn('Check again').click();
  await expect(page.locator('dialog')).toContainText('1 of 2');
  await expect(btn('Start recording')).toBeEnabled();
  expect(uploads).toBe(0);
});

test('real MediaRecorder upload reports a sanitized provider error and refreshes the allowance', async ({
  page,
}) => {
  let remaining = 2;
  await page.route('**/api/voice/status', (r) => r.fulfill({ json: { enabled: true, limit: 2, remaining } }));
  await page.route('**/api/voice/transcribe**', (r) => {
    expect(r.request().postDataBuffer()!.length).toBeGreaterThan(100);
    remaining--;
    return r.fulfill({
      status: 503,
      json: { error: 'provider_access', providerStatus: 401, message: 'PRIVATE_TEST_DATA' },
    });
  });
  await page.addInitScript(() => {
    // Feed a tone to Chromium's native recorder without touching a physical microphone.
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          const ctx = new AudioContext();
          await ctx.resume();
          const signal = ctx.createOscillator();
          const dest = ctx.createMediaStreamDestination();
          signal.connect(dest);
          signal.start();
          return dest.stream;
        },
      },
    });
  });
  await page.goto('/');
  await page.getByLabel('Voice input').click();
  await page.getByRole('button', { name: 'Start recording' }).click();
  await page.getByRole('button', { name: /Stop recording · [1-9]/ }).click();
  await expect(page.getByRole('alert')).toContainText('Sarvam denied access');
  await expect(page.getByRole('alert')).toContainText('HTTP 401');
  await expect(page.locator('dialog')).toContainText('1 of 2');
  await expect(page.locator('body')).not.toContainText('PRIVATE_TEST_DATA');
  expect(remaining).toBe(1);
});
