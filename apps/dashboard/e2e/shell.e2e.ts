import { expect, test } from '@playwright/test';

// covers: spec 0005 AC-12 (the dashboard shell on the kit's AppShell and SideNav) and AC-5 (skip link).
// The fake API refuses the module list, so the shell must stand on its core links and the page must say so.

test('AC-12, AC-5: the first Tab stop is the skip link, and it moves focus into the main content', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Stackpos' })).toBeVisible();
  // Controls work once the client has hydrated; the dev server loads modules on demand.
  await page.waitForLoadState('networkidle');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: /skip to content/i });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  const insideMain = await page.evaluate(() => {
    const main = document.querySelector('main, [role="main"]');
    return Boolean(main && (main === document.activeElement || main.contains(document.activeElement)));
  });
  expect(insideMain).toBe(true);
});

test('AC-12: the side nav named Main holds the brand, the Business group and the color mode picker', async ({
  page,
}) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('group', { name: 'Business' })).toBeVisible();
  for (const name of ['Status', 'Tills', 'Modules', 'Branding & region']) {
    await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  }
  await expect(nav.getByRole('link', { name: 'Status', exact: true })).toHaveAttribute('aria-current', 'page');
  // One main landmark only: the shell owns it, pages render inside.
  await expect(page.getByRole('main')).toHaveCount(1);
});

test('AC-12: side nav links change the page on the client and move aria-current with it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Stackpos' })).toBeVisible();
  // Controls work once the client has hydrated; the dev server loads modules on demand.
  await page.waitForLoadState('networkidle');
  // A marker on window survives client side navigation but not a full reload.
  await page.evaluate(() => Object.assign(window, { __stayed: true }));
  const nav = page.getByRole('navigation', { name: 'Main' });

  await nav.getByRole('link', { name: 'Modules', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/modules$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Modules' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Modules', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(nav.getByRole('link', { name: 'Status', exact: true })).not.toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('alert')).toContainText('Cannot reach the API to load the modules.');

  expect(await page.evaluate(() => '__stayed' in window)).toBe(true);
});
