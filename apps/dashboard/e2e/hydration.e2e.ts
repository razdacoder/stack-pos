import { expect, test } from '@playwright/test';
// covers: spec 0005 AC-1 (the dashboard renders kit components through SSR with no hydration warning).

// React reports a server and client markup difference on the console (dev) or as error #418/#423 (prod).
const HYDRATION = /hydrat|did not match|#418|#423/i;

test('the dashboard renders through SSR with the Stackpos theme and no hydration mismatch', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Welcome, Ada' })).toBeVisible();
  // The root Theme copies its name to <html> once hydrated, so portals get the theme too.
  await expect(page.locator('html')).toHaveAttribute('data-astryx-theme', 'stackpos');

  expect(problems.filter((text) => HYDRATION.test(text))).toEqual([]);
});
