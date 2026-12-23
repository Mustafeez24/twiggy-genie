import { expect, test } from '@playwright/test';

// Opt into the real three-minute demo clock. No mock events or database time travel.
test('delivery progresses through all five live stages', async ({ page }) => {
  test.skip(
    process.env.TWIGGY_FULL_TRACKING !== '1',
    'Set TWIGGY_FULL_TRACKING=1 for the 3-minute simulator.',
  );
  test.setTimeout(270000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Show masala dosa' }).click();
  await page.locator('.result button').first().click();
  await page.getByRole('button', { name: /^Confirm order/ }).click();
  const tracker = page.getByRole('region', { name: 'Order tracking' });
  await expect(tracker).toBeVisible({ timeout: 20000 });
  const steps = tracker.getByRole('listitem');
  await expect(steps).toHaveCount(5);
  const labels = ['Placed', 'Accepted', 'Preparing', 'Out for delivery', 'Delivered'];
  for (const [index, label] of labels.entries()) {
    await expect(steps.nth(index)).toHaveAttribute('aria-current', 'step', { timeout: 135000 });
    await expect(tracker.getByRole('status')).toHaveText(label + ' · Step ' + (index + 1) + ' of 5');
    await expect(steps.nth(index).locator('time')).toHaveAttribute('datetime', /T/);
    console.log('Observed ' + label);
  }
  await expect(tracker).toContainText('Complete');
  await expect(tracker.locator('time')).toHaveCount(5);
  await expect(tracker.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
});
