import { expect, test } from '@playwright/test';

// Spec 0005 AC-20: the first server render already carries the business accent and the cookie's
// mode (no flash), HTML is never cached, and a failed branding read falls back to the defaults.

const HYDRATION = /hydrat|did not match|#418|#423/i;
const origin = 'http://localhost:3100';

test('the server render carries the business accent and the chosen mode', async ({ request }) => {
  const response = await request.get('/', { headers: { cookie: 'fake_api=branded; stackpos_theme=dark' } });
  expect(response.headers()['cache-control']).toBe('private, no-store');
  const html = await response.text();
  expect(html).toMatch(/<html[^>]*data-theme="dark"/);
  expect(html).toContain('@layer stackpos-brand');
  expect(html).toContain('--color-accent: light-dark(#e11d48');
});

test('with system mode the server names no mode, and a failed branding read uses the default teal', async ({
  request,
}) => {
  const html = await (await request.get('/')).text();
  expect(html).not.toMatch(/<html[^>]*data-theme=/);
  expect(html).toContain('--color-accent: light-dark(#0f766e');
});

test('contrast mode is dark plus the high contrast marker', async ({ request }) => {
  const html = await (await request.get('/', { headers: { cookie: 'stackpos_theme=contrast' } })).text();
  expect(html).toMatch(/<html[^>]*data-theme="dark"/);
  expect(html).toMatch(/<html[^>]*data-contrast="high"/);
});

test('the branding page renders the brand with no hydration mismatch, and the toggle writes the cookie', async ({
  page,
  context,
}) => {
  await context.addCookies([{ name: 'fake_api', value: 'branded', url: origin }]);
  const problems: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));

  await page.goto('/settings/branding');
  await expect(page.getByRole('heading', { level: 1, name: 'Branding & region' })).toBeVisible();
  const save = page.getByRole('button', { name: 'Save' });
  await expect(save).toHaveCSS('background-color', 'rgb(225, 29, 72)');

  // Controls work once the client has hydrated; the dev server loads modules on demand.
  await page.waitForLoadState('networkidle');
  await page.getByRole('combobox', { name: 'Color mode' }).click();
  await page.getByRole('option', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const cookies = await context.cookies(origin);
  expect(cookies.find((cookie) => cookie.name === 'stackpos_theme')?.value).toBe('dark');

  expect(problems.filter((text) => HYDRATION.test(text))).toEqual([]);
});
