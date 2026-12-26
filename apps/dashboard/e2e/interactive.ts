import { expect, type Locator } from '@playwright/test';

/**
 * Waits until React answers for this element. The server render shows every control before the client has hydrated it,
 * and a click in between is lost. A quiet network does not prove it: the dev server sends hundreds of modules on
 * demand, with pauses longer than Playwright's `networkidle` waits for. React marks each element it takes over.
 */
export async function interactive(control: Locator): Promise<void> {
  await expect
    .poll(() => control.evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps$'))), {
      message: 'React has taken over the control',
      timeout: 45_000,
    })
    .toBe(true);
}
