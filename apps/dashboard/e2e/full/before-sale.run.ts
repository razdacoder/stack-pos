import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { interactive } from '../interactive';
import { given, owner } from './people';

// covers: spec 0009 AC-24, from an empty database to a pairing code: the wizard, a product, a cashier and a till.
test('sets up the shop and gets it ready to sell', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup$/);
  const next = page.getByRole('button', { name: 'Continue' });
  const step = (name: string) => expect(page.getByRole('heading', { level: 1, name })).toBeVisible();

  await interactive(next);
  await page.getByLabel(/^Setup code/).fill(given('SETUP_CODE'));
  await next.click();
  await step('Your business');
  await page.getByLabel(/^Business name/).fill('Full Run Stores');
  await next.click();
  await step('First branch');
  await page.getByLabel(/^Branch name/).fill('Main shop');
  await next.click();
  await step('Tax');
  await page.getByRole('radio', { name: /Yes, it is in the price/ }).check();
  await next.click();
  await step('You, the owner');
  await page.getByLabel(/^Your name/).fill(owner.name);
  await page.getByLabel(/^Email/).fill(owner.email);
  await page.getByLabel(/^Password/).fill(owner.password);
  await page.getByLabel(/^Your till PIN/).fill(owner.pin);
  await next.click();
  await step('Review');
  await page.getByRole('button', { name: 'Create the shop' }).click();

  // The server restarts with the retail module, then the owner is already signed in.
  const menu = page.getByRole('navigation', { name: 'Main' });
  await expect(menu).toBeVisible({ timeout: 60_000 });

  await menu.getByRole('link', { name: 'Products' }).click();
  await page.getByRole('button', { name: 'Add your first product' }).click();
  await page.getByLabel(/^Name/).fill('Palm oil 1L');
  await page.getByLabel(/^Price/).fill('1500');
  await page.getByRole('dialog').getByRole('button', { name: 'Add product' }).click();
  await expect(page.getByRole('row', { name: /Palm oil 1L/ })).toContainText('1,500.00');

  await menu.getByRole('link', { name: 'Staff' }).click();
  await page.getByRole('button', { name: 'Add your first cashier' }).click();
  await page.getByLabel(/^Name/).fill(given('CASHIER_NAME'));
  await page.getByLabel(/^PIN/).fill(given('CASHIER_PIN'));
  await page.getByRole('dialog').getByRole('button', { name: 'Add cashier' }).click();
  await expect(page.getByRole('row', { name: new RegExp(given('CASHIER_NAME')) })).toContainText('Main shop');

  await menu.getByRole('link', { name: 'Tills' }).click();
  await page.getByRole('button', { name: 'Add your first till' }).click();
  await page.getByLabel(/^Name/).fill('Front counter');
  await page.getByRole('dialog').getByRole('button', { name: 'Add till' }).click();
  const code = page.getByRole('status', { name: 'Pairing code' });
  await expect(code).toHaveText(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  await writeFile(given('PAIRING_CODE_FILE'), await code.innerText());
});
