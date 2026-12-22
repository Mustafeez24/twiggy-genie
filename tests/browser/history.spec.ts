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
      await expect(page.locator('.result').first()).toContainText('Biryani');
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
