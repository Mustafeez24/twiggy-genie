import { test, expect, type Page } from '@playwright/test';

async function speech(page: Page, api = 'SpeechRecognition') {
  await page.addInitScript((api) => {
    const w = window as any;
    w.cancelled = 0;
    w.aborted = 0;
    for (const key of ['SpeechRecognition', 'webkitSpeechRecognition'])
      Object.defineProperty(window, key, { value: undefined, configurable: true });
    if (api)
      Object.defineProperty(window, api, {
        value: class {
          start() {
            w.listener = this;
          }
          abort() {
            w.aborted++;
          }
          stop() {
            w.stopped = true;
          }
        },
      });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      value: class {
        constructor(public text: string) {}
      },
    });
    Object.defineProperty(window, 'speechSynthesis', {
      value: api
        ? {
            speak(u: any) {
              w.said = u;
            },
            getVoices() {
              return [{ lang: 'en-US' }, { lang: 'en-IN', localService: true }];
            },
            cancel() {
              w.cancelled++;
            },
          }
        : undefined,
    });
  }, api);
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function dictate(page: Page, message: string, auto = false) {
  await button(page, 'Voice input').click();
  const mode = page.getByRole('checkbox', { name: 'Send food searches automatically' });
  if (auto) await expect(mode).toBeChecked();
  else await mode.uncheck();
  await button(page, 'Start listening').click();
  expect(await page.evaluate(() => (window as any).listener.lang)).toBe('en-IN');
  await page.evaluate((text) => {
    const w = window as any;
    const emit = w.listener.onresult;
    emit({
      results: [
        { isFinal: true, 0: { transcript: 'Show me' } },
        { isFinal: false, 0: { transcript: 'something' } },
      ],
    });
    emit({ results: [{ isFinal: true, 0: { transcript: text } }] });
    // A queued duplicate event from a slow speech service must be ignored.
    emit({ results: [{ isFinal: true, 0: { transcript: text } }] });
  }, message);
  if (auto) {
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.mine').last()).toHaveText(message);
    await expect(button(page, 'Voice input')).toBeEnabled();
    return;
  }
  await expect(page.getByLabel('Your transcript')).toHaveValue(message);
  await button(page, 'Use draft').click();
  await expect(page.getByLabel('Message Genie')).toHaveValue(message);
}

for (const api of ['SpeechRecognition', 'webkitSpeechRecognition']) {
  test(api + ' drafts use the ordinary preview and separate approval', async ({ page }) => {
    await page.setViewportSize({ width: api.startsWith('webkit') ? 390 : 1360, height: 830 });
    await speech(page, api);
    const messages: string[] = [],
      uploads: string[] = [];
    page.on('request', (r) => {
      if (r.method() !== 'POST') return;
      if (r.url().endsWith('/api/chat')) messages.push(r.postDataJSON().message);
      if (r.url().includes('/api/voice/')) uploads.push(r.url());
    });
    await page.goto('/');
    await dictate(page, 'Show masala dosa');
    expect(messages).toEqual([]);
    await button(page, 'Send message').click();
    await expect(page.locator('.result').first()).toBeVisible();
    await dictate(page, 'Add first');
    await button(page, 'Send message').click();
    await expect(page.locator('.approvals')).toBeVisible();
    await button(page, 'Listen').click();
    const said = await page.evaluate(() => (window as any).said);
    expect(said.lang).toBe('en-IN');
    expect(said.voice.lang).toBe('en-IN');
    expect(said.text).toContain('272 rupees');
    expect(said.text).not.toContain('Bengaluru');
    await button(page, 'Stop audio').click();
    expect(await page.evaluate(() => (window as any).cancelled)).toBe(1);
    await dictate(page, 'yes');
    expect(messages).toEqual(['Show masala dosa', 'Add first']);
    await expect(page.locator('.approvals')).toBeVisible();
    await expect(page.locator('.tracker')).toHaveCount(0);
    await button(page, 'Send message').click();
    await expect(page.locator('.tracker')).toBeVisible();
    expect(messages).toEqual(['Show masala dosa', 'Add first', 'yes']);
    expect(uploads).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
test('close cancels recognition, permission denial and TTS errors keep typed chat usable', async ({
  page,
}) => {
  await speech(page);
  await page.goto('/');
  await button(page, 'Voice input').click();
  await button(page, 'Start listening').click();
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => (window as any).aborted)).toBe(1);
  await button(page, 'Voice input').click();
  await button(page, 'Start listening').click();
  await page.evaluate(() => (window as any).listener.onerror({ error: 'not-allowed' }));
  await expect(page.getByRole('alert')).toContainText('microphone access');
  await page.keyboard.press('Escape');
  await button(page, 'Show masala dosa').click();
  await button(page, 'Listen').click();
  await page.evaluate(() => (window as any).said.onerror());
  await expect(page.locator('.listenRow')).toContainText('Audio unavailable');
  await expect(page.getByLabel('Message Genie')).toBeEditable();
});
test('missing speech APIs keep typing and text available with cloud disabled', async ({ page }) => {
  await speech(page, '');
  await page.goto('/');
  await button(page, 'Voice input').click();
  await expect(page.getByRole('dialog')).toContainText('Speech recognition is unavailable');
  await button(page, 'Back to typing').click();
  await button(page, 'Show masala dosa').click();
  await expect(page.locator('.listenRow')).toContainText('Audio unavailable');
  await expect(page.getByLabel('Message Genie')).toBeEditable();
});

async function fakeMic(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          const ctx = new AudioContext();
          await ctx.resume();
          const osc = ctx.createOscillator();
          const dest = ctx.createMediaStreamDestination();
          osc.connect(dest);
          osc.start();
          return dest.stream;
        },
      },
    });
  });
}

for (const api of ['SpeechRecognition', '']) {
  test(
    'explicit Gemini recording after ' + (api ? 'browser error' : 'missing recognition'),
    async ({ page }) => {
      await speech(page, api);
      await page.route('**/api/voice/status', (r) =>
        r.fulfill({
          json: {
            enabled: true,
            gemini: { enabled: true, limit: 2, remaining: 2 },
            sarvam: { enabled: false },
          },
        }),
      );
      let uploads = 0;
      await page.route('**/api/voice/gemini/transcribe', (r) => {
        uploads++;
        expect(r.request().headers().authorization).toMatch(/^Bearer /);
        expect(r.request().postDataBuffer()?.readUInt32BE(0)).toBe(0x1a45dfa3);
        return r.fulfill({ json: { transcript: 'yes' } });
      });
      await fakeMic(page);
      await page.goto('/');
      await button(page, 'Voice input').click();
      if (api) {
        await button(page, 'Start listening').click();
        await page.evaluate(() => (window as any).listener.onerror({ error: 'network' }));
        await expect(page.getByRole('alert')).toContainText('Browser recognition failed');
        await button(page, 'Google Gemini').click();
      }
      await expect(page.getByRole('dialog')).toContainText('sends the clip');
      expect(uploads).toBe(0);
      await button(page, 'Record with Gemini').click();
      await page.getByRole('button', { name: /Stop recording · [1-9]/ }).click();
      await expect(page.getByLabel('Your transcript')).toHaveValue('yes');
      await button(page, 'Use draft').click();
      await expect(page.getByLabel('Message Genie')).toHaveValue('yes');
      await expect(page.locator('.mine')).toHaveCount(0);
      expect(uploads).toBe(1);
    },
  );
}

test('spoken edits respect the cart budget and require a separate restaurant switch', async ({ page }) => {
  await speech(page);
  await page.goto('/');
  const say = async (words: string) => {
    await dictate(page, words);
    await button(page, 'Send message').click();
    await expect(button(page, 'Voice input')).toBeEnabled();
  };
  await say('Show chilli paneer');
  await say('Add option 3');
  const cart = page.locator('aside');
  await expect(cart).toContainText('Chilli Paneer (Combo)');
  await say('double it');
  await expect(page.locator('.answer').last()).toContainText('₹500');
  await expect(cart).toContainText('₹272');
  await expect(page.locator('.approvals')).toHaveCount(0);
  await say('Show masala dosa');
  await say('Add first');
  await expect(button(page, 'Switch restaurant')).toBeVisible();
  await expect(cart).toContainText('Chilli Paneer (Combo)');
  await say('Switch restaurant');
  await expect(cart).toContainText('Masala Dosa');
  await expect(cart).not.toContainText('Chilli Paneer');
  await expect(page.locator('.approvals')).toBeVisible();
  await say('no');
  await expect(page.locator('.tracker')).toHaveCount(0);
  await expect(page.locator('.answer').last()).toContainText('No order placed');
});

test('conversational voice searches show four consecutive result lists and leave checkout untouched', async ({
  page,
}) => {
  await speech(page);
  await page.goto('/');
  for (const [message, match] of [
    ['hey can you show me like a pav bhaji', /pav bhaji/i],
    ['can I get like dosa', /dosa/i],
    ['what else you can give me under 500 suggest me some food', /\S/],
    ['kya aapke pass Kuchh khane ko Milega Jaise noodles ya Kuchh aur', /noodles/i],
  ] as const) {
    await dictate(page, message, true);
    const list = page.locator('.result');
    await expect(list).toHaveCount(3);
    for (const row of await list.all()) {
      await expect(row.locator('strong')).toHaveText(match);
      await expect(row.locator('small')).toHaveText(/^(?:Veg|Jain friendly)\b/i);
      await expect(row.locator('small')).not.toContainText(/peanut/i);
      expect(Number((await row.locator('b').innerText()).slice(1))).toBeLessThan(500);
    }
    await expect(page.locator('.approvals')).toHaveCount(0);
    await expect(page.locator('aside')).toContainText('Your cart is empty');
  }
});

for (const api of ['SpeechRecognition', 'webkitSpeechRecognition']) {
  test(
    api + ' auto-sends both foods exactly once and holds edits and consent for review',
    async ({ page }) => {
      await page.setViewportSize({ width: api.startsWith('webkit') ? 390 : 1360, height: 810 });
      await speech(page, api);
      const requests: any[] = [];
      page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().endsWith('/api/chat')) requests.push(r.postDataJSON());
      });
      await page.goto('/');
      const message = 'hey can you show me masala dosa and Pav Bhaji';
      await dictate(page, message, true);
      const cards = page.locator('.result');
      await expect(cards).toHaveCount(2);
      await expect(cards.nth(0)).toContainText(/Masala Dosa/i);
      await expect(cards.nth(1)).toContainText(/Pav Bhaji/i);
      await expect(page.locator('.results')).toContainText('different restaurants');
      await expect(page.locator('aside')).toContainText('Your cart is empty');
      expect(requests).toEqual([{ message, voiceSearch: true }]);
      for (const words of ['Add option 2', 'yes']) {
        await button(page, 'Voice input').click();
        await button(page, 'Start listening').click();
        await page.evaluate(
          (text) =>
            (window as any).listener.onresult({ results: [{ isFinal: true, 0: { transcript: text } }] }),
          words,
        );
        await expect(page.getByLabel('Your transcript')).toHaveValue(words);
        expect(requests).toHaveLength(words === 'yes' ? 2 : 1);
        await button(page, 'Use draft').click();
        if (words === 'Add option 2') {
          await button(page, 'Send message').click();
          await expect(page.locator('.approvals')).toBeVisible();
          await expect(page.locator('aside')).toContainText('Pav Bhaji');
        }
      }
      await expect(page.locator('.approvals')).toBeVisible();
      await expect(page.locator('.tracker')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    },
  );
}

test('Hinglish voice browsing, ordinal, quantity and explicit checkout stay in sync', async ({ page }) => {
  await speech(page);
  await page.goto('/');
  for (const [phrase, match] of [
    ['Kuchh dikha sakte hain kya food under 300', /₹/],
    ['kya aapke pass dosa item hai', /Dosa/i],
    ['hey can you show me like noodles or something Chinese item', /Hakka Noodles/i],
    ['show me pav bhaji', /Pav Bhaji/i],
  ] as const) {
    await dictate(page, phrase, true);
    await expect(page.locator('.results')).toContainText(match);
    await expect(page.locator('.results')).not.toContainText(/No eligible match/i);
    await expect(page.locator('aside')).toContainText('Your cart is empty');
  }
  for (const [message, total] of [
    ['first option add kar do', '₹92'],
    ['do kar do', '₹184'],
    ['I am ok with that please play Say order and confirm', '₹184'],
    ['I am good place that order please', '₹184'],
  ] as const) {
    await dictate(page, message);
    await button(page, 'Send message').click();
    await expect(page.locator('.mine').last()).toHaveText(message);
    await expect(button(page, 'Voice input')).toBeEnabled();
    await expect(page.locator('.approvals')).toBeVisible();
    await expect(page.locator('aside')).toContainText(total);
    await expect(page.locator('.tracker')).toHaveCount(0);
  }
  await dictate(page, 'yes');
  await expect(page.locator('.tracker')).toHaveCount(0);
  await button(page, 'Send message').click();
  await expect(page.locator('.tracker')).toBeVisible();
});

test('a busy Gemini leaves one attempt and Browser can search without replaying audio', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await speech(page);
  await fakeMic(page);
  let uploads = 0;
  const sent: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/chat') sent.push(r.postDataJSON().message);
  });
  await page.route('**/api/voice/status', (r) =>
    r.fulfill({
      json: {
        enabled: true,
        gemini: { enabled: true, limit: 3, remaining: 2 - uploads },
        sarvam: { enabled: false },
      },
    }),
  );
  await page.route('**/api/voice/gemini/transcribe', async (r) => {
    uploads++;
    await r.fulfill({
      status: 503,
      json: { error: 'gemini_busy', providerStatus: 503, message: 'private details' },
    });
  });
  await page.goto('/');
  await button(page, 'Voice input').click();
  await button(page, 'Google Gemini').click();
  await button(page, 'Record with Gemini').click();
  await page.getByRole('button', { name: /Stop recording · [1-9]/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText(/Gemini is busy.*503.*Browser/);
  await expect(dialog).not.toContainText('private details');
  await expect(dialog).toContainText('1 of 3 server attempts left');
  expect(sent).toEqual([]);
  await button(page, 'Browser').click();
  await button(page, 'Start listening').click();
  const phrase = 'Mujhe 300 rupaye ke andar kuch spicy vegetarian khana chahiye peanuts ke bagair.';
  await page.evaluate(
    (text) =>
      (window as any).listener.onresult({
        results: [{ isFinal: true, 0: { transcript: text } }],
      }),
    phrase,
  );
  await expect(page.locator('.result')).toHaveCount(3);
  await expect(page.locator('aside')).toContainText('Your cart is empty');
  await expect(page.locator('.approvals')).toHaveCount(0);
  expect(sent).toEqual([phrase]);
  expect(uploads).toBe(1);
});
