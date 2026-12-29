import { expect, test, type BrowserContext } from '@playwright/test';
import { interactive } from './interactive';

// covers: spec 0010 AC-17 (the branch form over the real server functions, two people at once, and a narrow window).
const branded = (context: BrowserContext) =>
  context.addCookies([{ name: 'fake_api', value: 'branded', url: 'http://localhost:3100' }]);

test('AC-17: one of two people saves a branch, and the other sees both versions', async ({ page, context }) => {
  await branded(context);
  const other = await context.newPage();
  for (const tab of [page, other]) {
    // One tab after the other.
    // oxlint-disable-next-line no-await-in-loop
    await tab.goto('/settings/branches');
    // oxlint-disable-next-line no-await-in-loop
    await interactive(tab.getByRole('button', { name: 'Save Yaba' }));
  }
  const formOf = (tab: typeof page) => tab.getByRole('region', { name: /\(YAB\)$/ });
  await formOf(page)
    .getByLabel(/^Receipt footer/)
    .fill('Thank you\nNo refunds');
  await expect(formOf(page).getByText('20 of 300 characters, 2 of 6 lines')).toBeVisible();
  await formOf(page).getByRole('button', { name: 'Save Yaba' }).click();
  await expect(formOf(page).getByText('Saved', { exact: true })).toBeVisible();

  await formOf(other)
    .getByLabel(/^Phone/)
    .fill('0900 111 1111');
  await formOf(other).getByRole('button', { name: 'Save Yaba' }).click();
  await expect(formOf(other).getByText('Someone changed this branch after you opened it')).toBeVisible();
  await expect(formOf(other).getByText(/^Now saved: Thank you/)).toBeVisible();
  const shots = process.env['E2E_SHOTS'];
  if (shots) await other.screenshot({ path: `${shots}/branches-conflict.png`, fullPage: true });
  await formOf(other).getByRole('button', { name: 'Take theirs' }).click();
  await expect(formOf(other).getByLabel(/^Receipt footer/)).toHaveValue('Thank you\nNo refunds');

  await other.setViewportSize({ width: 360, height: 740 });
  expect(await other.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (shots) await other.screenshot({ path: `${shots}/branches-narrow.png`, fullPage: true });
});
