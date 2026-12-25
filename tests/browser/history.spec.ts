import { test, expect } from '@playwright/test';
for (const width of [390, 1360]) {
  test(
    'new chat, recent history and provider-free selection at ' + width + 'px',
    async ({ page, context }) => {
      await page.setViewportSize({ width, height: 850 });
      await page.goto('/');
      const input = page.getByLabel('Message Genie');
      const send = async (text: string) => {
        await input.fill(text);
        await input.press('Enter');
      };
      const icon = await page.locator('link[rel="icon"]').getAttribute('href');
      expect(icon).toMatch(/twiggy-genie.*svg/);
      expect((await page.request.get(icon!)).headers()['content-type']).toContain('image/svg+xml');
      await send('Need briyani');
      await expect(page.locator('.answer').last()).toContainText('couldn’t find Biryani in Bengaluru');
      await expect(page.locator('.result')).toHaveCount(0);
      await page.getByRole('button', { name: 'Show rice dishes' }).click();
      await expect(page.locator('.result strong').first()).toContainText(/rice/i);
      await expect(page.locator('.approvals')).toHaveCount(0);
      await page.getByRole('button', { name: 'Something spicy' }).click();
      await expect(page.locator('.result')).toHaveCount(3);
      await expect(page.locator('.result small').first()).toHaveText(/Spice [345]/);
      const third = (await page.locator('.result strong').nth(2).innerText()).replace(/^3\. /, '');
      await send('third one');
      await expect(page.locator('.approvals')).toBeVisible();
      await expect(page.locator('.answer').last()).toContainText(third);
      await expect(page.locator('body')).not.toContainText('provider_');
      await page.reload();
      await expect(page.locator('.welcome')).toBeVisible();
      await expect(page.locator('.approvals')).toHaveCount(0);
      await expect(page.locator('.conversation')).toHaveCount(0);
      if (width < 1120) await page.getByRole('button', { name: /^History/ }).click();
      await page.getByRole('button', { name: /Need briyani/ }).click();
      await expect(page.locator('.pastLines')).toContainText(third);
      await expect(page.locator('.pastLines button')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await send('yes');
      await expect(page.locator('.answer').last()).toContainText('no current review');
      const fresh = await context.newPage();
      await fresh.setViewportSize({ width, height: 850 });
      await fresh.goto('/');
      await expect(fresh.locator('.pastSidebar .pastItems button')).toHaveCount(2);
      await expect(fresh.locator('.welcome')).toBeVisible();
      await expect(fresh.locator('.cartBar')).toContainText('1 item');
      expect(await fresh.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    },
  );
}

test('return after inactivity starts a fresh chat and leaves the previous chat readable', async ({
  page,
}) => {
  await page.clock.install();
  await page.goto('/');
  await page.getByRole('button', { name: 'Something spicy' }).click();
  await expect(page.locator('.result')).toHaveCount(3);
  await page.clock.fastForward(31 * 60 * 1000);
  await expect(page.locator('.welcome')).toBeVisible();
  await expect(page.locator('.pastItems')).toContainText('Show me spicy food');
});

test('dish search after changing diet, budget and delivery city', async ({ page }) => {
  await page.goto('/');
  const input = page.getByLabel('Message Genie');
  const send = async (text: string) => {
    await input.fill(text);
    await input.press('Enter');
  };
  const last = page.locator('.answer').last();
  const preferences = page.getByLabel('Account settings');
  await send('malai takka');
  await expect(last).toContainText('Malai Tikka in Bengaluru');
  await preferences.click();
  await page.getByLabel('Diet').selectOption('nonveg');
  await page.getByLabel('Budget').fill('1000');
  await page.getByText('Save preferences').click();
  await expect(page.locator('aside')).toContainText('₹1000');
  await send('briyani');
  await expect(last).toContainText('Biryani in Bengaluru');
  await expect(page.locator('.result')).toHaveCount(0);
  await send('chicken briyani');
  await expect(last).toContainText('Chicken Biryani in Bengaluru');
  await page.getByRole('button', { name: 'Show chicken dishes' }).click();
  await expect(page.locator('.result strong').first()).toContainText(/chicken/i);
  await expect(page.locator('.approvals')).toHaveCount(0);
  await preferences.click();
  await page.getByLabel('City').selectOption('Hyderabad');
  await page.getByText('Save preferences').click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await send('chicken briyani');
  await expect(page.locator('.result strong').first()).toContainText('Chicken Biryani');
  for (const title of await page.locator('.result strong').allTextContents())
    expect(title).toContain('Chicken Biryani');
  await expect(page.locator('aside')).toContainText('Peanuts');
  await expect(page.locator('aside')).toContainText('Your cart is empty');
});

test('need 2 updates a single reviewed line and requires fresh approval', async ({ page }) => {
  await page.goto('/');
  const input = page.getByLabel('Message Genie');
  const send = async (text: string) => {
    await input.fill(text);
    await input.press('Enter');
  };
  await send('Schezwan fried rice');
  await expect(page.locator('.result strong').first()).toContainText('Schezwan Fried Rice');
  await send('1');
  await expect(page.locator('.answer').last()).toContainText('1 × Schezwan Fried Rice');
  await send('need 2');
  await expect(page.locator('.answer').last()).toContainText('2 × Schezwan Fried Rice');
  await expect(page.locator('aside')).toContainText('₹456');
  await expect(page.locator('.approvals')).toBeVisible();
  await expect(page.locator('.tracker')).toHaveCount(0);
  await send('place the order');
  // Both previews show ₹456. Wait for the new turn to finish before declining.
  await expect(page.locator('.answer')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'No, keep cart' })).toBeEnabled();
  await expect(page.locator('.answer').last()).toContainText('₹456 total');
  await expect(page.locator('.answer').last()).toContainText('Reply “yes”');
  await expect(page.locator('.tracker')).toHaveCount(0);
  await send('no');
  await expect(page.locator('.answer').last()).toContainText('No order placed');
});

test('multiple suggestions create a single review with a combined total', async ({ page }) => {
  await page.goto('/');
  const input = page.getByLabel('Message Genie');
  await input.fill('street food');
  await input.press('Enter');
  const all = page.getByRole('button', { name: /Add all 3/ });
  await expect(all).toBeVisible();
  const total = (await all.innerText()).match(/₹\d+/)?.[0];
  expect(total).toBeTruthy();
  await all.click();
  await expect(page.locator('.approvals')).toBeVisible();
  await expect(page.locator('.answer').last()).toContainText(total + ' total');
  await expect(page.locator('.tracker')).toHaveCount(0);
  await page.getByRole('button', { name: 'No, keep cart' }).click();
  await expect(page.locator('.answer').last()).toContainText('No order placed');
});

test('missing dosa varieties offer a separate search without adding a substitute', async ({ page }) => {
  await page.goto('/');
  const input = page.getByLabel('Message Genie');
  for (const [request, variety] of [
    ['rave dosa', 'Rava Dosa'],
    ['onion dosa', 'Onion Dosa'],
  ]) {
    await input.fill(request);
    await input.press('Enter');
    await expect(page.locator('.answer').last()).toContainText(variety + ' in Bengaluru');
    await expect(page.locator('.result')).toHaveCount(0);
    await expect(page.locator('.approvals')).toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Show other dosas' }).click();
  await expect(page.locator('.result').first()).toContainText('Masala Dosa');
  await expect(page.locator('aside')).toContainText('Your cart is empty');
  await expect(page.locator('.approvals')).toHaveCount(0);
});

test('a restaurant switch is explicit and independent of confirming checkout', async ({ page }) => {
  await page.goto('/');
  const input = page.getByLabel('Message Genie');
  const send = async (text: string) => {
    await input.fill(text);
    await input.press('Enter');
  };
  await send('Do you have rasmalai?');
  await expect(page.locator('.result').first()).toContainText('Rasmalai');
  await page.locator('.result button').first().click();
  await expect(page.locator('.approvals')).toBeVisible();
  await send('chole bhature');
  await expect(page.locator('.result').first()).toContainText('Chole Bhature');
  await page.locator('.result button').first().click();
  const change = page.getByRole('button', { name: 'Switch restaurant' });
  await expect(change).toBeVisible();
  await expect(page.locator('aside')).toContainText('Rasmalai');
  await change.click();
  await expect(page.locator('.approvals')).toBeVisible();
  await expect(page.locator('aside')).toContainText('Chole Bhature');
  await expect(page.locator('aside')).not.toContainText('Rasmalai');
  await page.getByRole('button', { name: 'No, keep cart' }).click();
  await expect(page.locator('.answer').last()).toContainText('No order placed');
});

test('the first typed search waits for demo startup and sends exactly once', async ({ page }) => {
  // Hold only the startup request. Use the real session, chat stream and catalogue.
  let resume!: () => void;
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route('**/api/demo/resume', async (route) => {
    await gate;
    await route.continue();
  });
  let posts = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/chat') posts++;
  });
  const input = page.getByLabel('Message Genie');
  const send = page.getByRole('button', { name: 'Send message' });
  try {
    const restoring = page.waitForRequest('**/api/demo/resume');
    await page.goto('/');
    await restoring;
    await expect(input).toBeVisible();
    expect(await input.isEditable()).toBe(false);
    await expect(send).toBeDisabled();
    expect(posts).toBe(0);
  } finally {
    resume();
  }
  await expect(input).toBeEditable();
  await input.fill('rave dosa');
  await expect(send).toBeEnabled();
  await input.press('Enter');
  await expect(page.locator('.answer').last()).toContainText('Rava Dosa in Bengaluru');
  await expect(input).toBeEditable();
  expect(posts).toBe(1);
  await expect(page.locator('.approvals')).toHaveCount(0);
});
