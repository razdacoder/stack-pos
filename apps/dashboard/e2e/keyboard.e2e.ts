import { expect, test } from '@playwright/test';

// Spec 0005 AC-8 in the real app: the provider mounts the shortcut root, so F1 opens the help sheet on
// any page and Escape closes it.
test('F1 opens the keyboard shortcuts sheet and Escape closes it', async ({ page }) => {
  await page.goto('/');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  // Everything visible comes from the server render, so retry until the client has hydrated and
  // answers the key (a dev server compiles the first load slowly).
  await expect(async () => {
    await page.keyboard.press('F1');
    await expect(sheet).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expect(sheet.getByText('Show keyboard shortcuts')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});
