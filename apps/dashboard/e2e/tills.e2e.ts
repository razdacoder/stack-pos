import { expect, test } from '@playwright/test';
import { interactive } from './interactive';

// covers: spec 0008 AC-26 in a real browser: the list, adding a till with the keyboard, and a narrow window.
test.beforeEach(async ({ context }) => {
  await context.addCookies([{ name: 'fake_api', value: 'branded', url: 'http://localhost:3100' }]);
});

test('AC-26: lists the tills and adds one with the keyboard, showing its code once', async ({ page }) => {
  await page.goto('/settings/tills');
  await expect(page.getByRole('row', { name: /Drive through/ })).toContainText('2 changes kept back');

  const add = page.getByRole('button', { name: 'Add a till' });
  await interactive(add);
  await add.press('Enter');
  await page.getByLabel(/Name/).fill('Back office');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status', { name: 'Pairing code' })).toHaveText('K7QP-3WMX');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('K7QP-3WMX')).toHaveCount(0);
  await expect(page.getByRole('row', { name: /Back office/ })).toContainText('Waiting for its code');
});

test('AC-26: a narrow window scrolls the table, never the page', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await page.goto('/settings/tills');
  await expect(page.getByRole('heading', { level: 1, name: 'Tills' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(400);
});

test('says so when the API does not answer', async ({ page, context }) => {
  await context.clearCookies();
  await page.goto('/settings/tills');
  await expect(page.getByText('The tills could not be loaded')).toBeVisible();
});
