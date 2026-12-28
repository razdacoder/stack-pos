import { expect, test } from '@playwright/test';
import { interactive } from '../interactive';
import { given, owner } from './people';

// covers: spec 0009 AC-24, the last step: the sale made offline on the till is an order in the dashboard.
test('shows the sale the till made while it was offline', async ({ page }) => {
  await page.goto('/orders');
  await expect(page).toHaveURL(/\/sign-in/);
  const signIn = page.getByRole('button', { name: 'Sign in' });
  await interactive(signIn);
  await page.getByLabel(/^Email/).fill(owner.email);
  await page.getByLabel(/^Password/).fill(owner.password);
  await signIn.click();

  await expect(page).toHaveURL(/\/orders$/);
  const orders = page.getByRole('table').getByRole('link');
  await expect(orders).toHaveCount(1);
  const row = page.getByRole('row').filter({ has: page.getByRole('link') });
  await expect(row).toContainText(given('CASHIER_NAME'));
  await expect(row).toContainText('Main shop');
  await expect(row).toContainText('1,500.00');

  await orders.click();
  await expect(page.getByRole('region', { name: 'Items' }).first()).toContainText('Palm oil 1L');
  const payment = page.getByRole('region', { name: 'Payment' });
  await expect(payment).toContainText('2,000.00');
  await expect(payment).toContainText('500.00');
});
