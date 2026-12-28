import { expect, test, type BrowserContext } from '@playwright/test';
import { interactive } from './interactive';

// covers: spec 0009 AC-1 (no shop leads to the wizard), AC-3 (kinds that come later), AC-8 (no session leads to sign in,
// and a server that is down never redirects) in a real browser.
const server = (context: BrowserContext, value: string) =>
  context.addCookies([{ name: 'fake_api', value, url: 'http://localhost:3100' }]);

test('AC-1: without a shop every page leads to the wizard', async ({ page, context }) => {
  await server(context, 'empty');
  for (const path of ['/', '/orders', '/settings/tills', '/sign-in']) {
    // One page after the other, in one browser.
    // oxlint-disable-next-line no-await-in-loop
    await page.goto(path);
    // oxlint-disable-next-line no-await-in-loop
    await expect(page).toHaveURL(/\/setup$/);
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Setup code' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
});

test('AC-8: without a session a page leads to sign in, and remembers where to go', async ({ page, context }) => {
  await server(context, 'signed_out');
  await page.goto('/settings/tills');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings%2Ftills$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

  const submit = page.getByRole('button', { name: 'Sign in' });
  await interactive(submit);
  await submit.click();
  await expect(page.getByLabel(/^Email/)).toHaveAccessibleDescription(/Enter your email/);

  // Signed in, in another tab say: this page goes where it was heading.
  await server(context, 'branded');
  await page.reload();
  await expect(page).toHaveURL(/\/settings\/tills$/);
});

test('AC-8: a server that is down shows a retry page, without a redirect, and opens by itself', async ({
  page,
  context,
}) => {
  await server(context, 'down');
  await page.goto('/orders');
  await expect(page.getByRole('heading', { level: 1, name: 'The server is not answering' })).toBeVisible();
  await expect(page).toHaveURL(/\/orders$/);
  await interactive(page.getByRole('button', { name: 'Try now' }));

  await server(context, 'branded');
  await expect(page.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible({ timeout: 10_000 });
});

test('AC-8: a page already open stays when the server goes down, and says so', async ({ page, context }) => {
  await server(context, 'branded');
  await page.goto('/settings/tills');
  const modules = page.getByRole('link', { name: 'Modules', exact: true });
  await interactive(modules);
  await server(context, 'down');
  await modules.click();
  await expect(page.getByText('The server is not answering').first()).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await server(context, 'branded');
  await expect(page.getByText('The server is not answering')).toHaveCount(0, { timeout: 10_000 });
});

test('the wizard and the sign in page fit a narrow window', async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const [mode, path] of [
    ['empty', '/setup'],
    ['signed_out', '/sign-in'],
  ] as const) {
    // oxlint-disable-next-line no-await-in-loop
    await server(context, mode);
    // oxlint-disable-next-line no-await-in-loop
    await page.goto(path);
    // oxlint-disable-next-line no-await-in-loop
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
});
