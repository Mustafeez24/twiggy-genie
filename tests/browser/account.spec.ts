import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

// Disable model access in the test server. The dish shortcut uses the real MCP catalogue.
for (const width of [390, 1360]) {
  test('checkout and consent at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    const btn = (name: string) => page.getByRole('button', { name, exact: true });
    await page.goto('/');
    await btn('Show masala dosa').click();
    await expect(page.locator('.result').first()).toContainText('Masala Dosa');
    await expect(page.locator('.trace')).toContainText('No model call for this turn');
    await page.locator('.result button').first().click();
    await expect(btn('No, keep cart')).toBeVisible();
    if (width < 740) await page.locator('.cartBar').click();
    await page.getByRole('button', { name: /^Increase / }).click();
    await expect(page.getByText(/above your ₹500 limit/)).toBeVisible();
    await expect(page.locator('.approvals')).toHaveCount(0);
    if (width < 740) await page.locator('.cartBar').click();
    await btn('Review order').click();
    await btn('No, keep cart').click();
    await expect(page.getByText(/No order placed/)).toBeVisible();
    if (width < 740) await page.locator('.cartBar').click();
    await btn('Review order').click();
    await page.getByRole('button', { name: /^Confirm order/ }).click();
    await expect(page.locator('.tracker')).toBeVisible();
    await page.reload();
    await expect(page.locator('.tracker')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const tracker = page.getByRole('region', { name: 'Order tracking' });
    await btn('Cancel order').click();
    await btn('Keep order').click();
    await btn('Cancel order').click();
    await btn('Confirm cancellation').click();
    await expect(tracker.getByRole('status')).toHaveText('Cancelled');
    await expect(tracker.getByRole('button')).toHaveCount(0);
  });
}
test('register, edit budget, sign out and sign in', async ({ page }) => {
  const email = randomUUID() + '@example.test',
    password = randomUUID();
  const credentials = async () => {
    await page.locator('input[name=email]').fill(email);
    await page.locator('input[name=password]').fill(password);
  };
  await page.goto('/');
  await page.getByText('Sign in', { exact: true }).click();
  await page.getByText(/New here/).click();
  await credentials();
  await page.getByLabel('Delivery address').fill('Test lane');
  await page.getByRole('button', { name: 'Peanuts' }).click();
  await page.getByText('Create account', { exact: true }).click();
  await page.getByLabel('Account settings').click();
  await page.getByLabel('Budget').fill('750');
  await page.getByText('Save preferences').click();
  await expect(page.locator('aside')).toContainText('₹750');
  await page.getByText('Sign out', { exact: true }).click();
  await page.getByText('Sign in', { exact: true }).click();
  await credentials();
  await page.locator('dialog .primary').click();
  await expect(page.locator('aside')).toContainText('₹750');
  await expect(page.locator('aside')).toContainText('Peanuts');
});

test('clean browser opens signed out and exposes voice without uploading audio', async ({
  page,
  context,
}) => {
  expect((await context.cookies()).length).toBe(0);
  let uploads = 0;
  page.on('request', (r) => {
    if (r.url().includes('/api/voice/') && r.method() === 'POST') uploads++;
  });
  const pageResponse = await page.goto('/', { timeout: 100000 });
  expect(pageResponse?.ok()).toBe(true);
  const health = await page.request.get('/api/ready');
  expect(health.ok()).toBe(true);
  const { revision } = await health.json();
  expect(revision === null || /^[a-f0-9]{7}$/.test(revision)).toBe(true);
  await expect(page.locator('meta[name="twiggy-revision"]')).toHaveAttribute(
    'content', revision ?? 'unversioned',
  );
  await expect(page.locator('footer a[href="/api/ready"]')).toHaveText(
    revision ? 'Build ' + revision : 'Build details',
  );
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(button('Try demo')).toBeVisible();
  await expect(button('Sign in')).toBeVisible();
  await expect(page.locator('.mine')).toHaveCount(0);
  await expect(page.locator('.tracker')).toHaveCount(0);
  await button('Try demo').click();
  await expect(button('Sign out')).toBeVisible();
  await button('Voice input').click();
  await expect(page.getByRole('heading', { name: 'Talk to Genie' })).toBeVisible();
  const capabilities = await page.evaluate(() => ({
    secure: isSecureContext,
    recognition: 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window,
    playback: 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window,
  }));
  console.log('Browser API presence only', capabilities);
  expect(capabilities.secure).toBe(true);
  expect(uploads).toBe(0);
});
