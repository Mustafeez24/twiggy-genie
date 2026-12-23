import { test, expect } from '@playwright/test';
for (const width of [390, 1360]) {
  test('spelling clarification and doubling at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.goto('/');
    const input = page.getByLabel('Message Genie');
    async function send(text: string) {
      await input.fill(text);
      await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
      await input.press('Enter');
    }
    await send('dossa');
    await expect(page.locator('.answer').last()).toContainText('Did you mean');
    await expect(page.locator('.approvals')).toHaveCount(0);
    if (width === 390) await send('yes');
    else await page.getByRole('button', { name: 'Show Dosa', exact: true }).click();
    await expect(page.locator('.result').first()).toContainText('Dosa');
    await send('show chilli paneer');
    await expect(page.locator('.result').nth(2)).toContainText('Chilli Paneer (Combo)');
    await page.locator('.result button').nth(2).click();
    await expect(page.locator('.approvals')).toBeVisible();
    await send('double it');
    await expect(page.locator('.answer').last()).toContainText('₹544');
    await expect(page.locator('.answer').last()).toContainText('₹500');
    await expect(page.locator('.approvals')).toHaveCount(0);
    await expect(page.locator('.tracker')).toHaveCount(0);
  });
}

test('make first 2 preserves paneer until explicit switch and opens a two-dosa review', async ({ page }) => {
  test.setTimeout(130000);
  await page.goto('/');
  const input = page.getByLabel('Message Genie');
  const send = async (text: string) => {
    await input.fill(text);
    await expect(page.getByRole('button', { name: 'Send message' })).toBeEnabled();
    await input.press('Enter');
  };
  await page.getByRole('button', { name: 'Show chilli paneer', exact: true }).click();
  await expect(page.locator('.result')).toHaveCount(3);
  await page.getByLabel('Account settings').click();
  await page.getByLabel('Diet').selectOption('nonveg');
  await page.getByLabel('Budget').fill('1000');
  await page.getByText('Save preferences').click();
  const cart = page.locator('aside');
  await expect(cart).toContainText('₹1000');
  await send('Show chilli paneer');
  await expect(page.locator('.result').nth(2)).toContainText('Chilli Paneer (Combo)');
  await send('Add option 3');
  await expect(cart).toContainText('Chilli Paneer (Combo)');
  await send('doas');
  await expect(page.locator('.answer').last()).toContainText('Did you mean “Dosa”');
  await send('yes');
  await expect(page.locator('.result').first()).toContainText('Masala Dosa (Large)');
  await send('make first 2');
  const change = page.getByRole('button', { name: 'Switch restaurant' });
  await expect(change).toBeVisible();
  await expect(page.locator('.answer').last()).toContainText(
    '2 × Masala Dosa (Large) from Sweet Corner 85 for ₹544',
  );
  await expect(cart).toContainText('Chilli Paneer (Combo)');
  await expect(page.locator('.approvals')).toHaveCount(0);
  await change.click();
  await expect(page.locator('.approvals')).toBeVisible();
  await expect(cart).toContainText('₹544');
  await expect(cart).not.toContainText('Chilli Paneer');
  await expect(page.locator('.tracker')).toHaveCount(0);
  await page.getByRole('button', { name: 'No, keep cart' }).click();
  await expect(page.locator('.answer').last()).toContainText('No order placed');
});
