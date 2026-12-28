// covers: spec 0005 AC-1, AC-12 (the till renders on the kit in a real browser with the real stylesheet).
// Outside Tauri the core command fails, so the screen must still render and say so.
import { StackposUiProvider } from '@stackpos/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import './styles.css';
import { App } from './App';
import { FakeSync, status, TILL } from './sync-status/status.fixture.js';

afterEach(() => document.body.replaceChildren());

test('the till renders on the shared kit with the bundled Figtree font', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  createRoot(host).render(
    <StrictMode>
      <StackposUiProvider density="touch" mode="light">
        <App />
      </StackposUiProvider>
    </StrictMode>,
  );

  const heading = page.getByRole('heading', { level: 1, name: 'Stackpos Till' });
  await expect.element(heading).toBeVisible();
  expect(getComputedStyle(heading.element()).fontFamily).toMatch(/^"?Figtree Variable"?/);
  await expect.element(page.getByText(/Could not reach the till core/)).toBeVisible();
  expect(document.documentElement.getAttribute('data-astryx-theme')).toBe('stackpos-touch');
});

// covers: spec 0008 AC-26 (no till screen scrolls sideways, at the till's usual size and in a narrow window).
const unready = { ready: false, online: false };
const lastError = 'connect timed out';
test.each([
  ['unpaired', status({ state: 'unpaired', till: undefined, ...unready })],
  ['downloading', status({ ...unready, lastError })],
  ['locked', status({ state: 'locked', unsentSales: 3, ...unready })],
  ['lost', status({ state: 'store_unreadable', till: undefined, lostTillCode: 'T01', lostUnsentSales: 2 })],
  ['keychain', status({ state: 'keychain_unavailable', till: undefined })],
  [
    'selling',
    status({
      till: TILL,
      online: false,
      unsentSales: 12,
      oldestUnsentAt: '2026-01-01T08:00:00.000Z' as never,
      block: 'upgrade_required',
      clockDriftMs: 600_000,
    }),
  ],
])('the %s screen fits the window', async (name, now) => {
  const host = document.createElement('div');
  document.body.append(host);
  createRoot(host).render(
    <StackposUiProvider density="touch" mode="light">
      <App source={new FakeSync(now)} />
    </StackposUiProvider>,
  );
  await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible();
  for (const [width, height] of [
    [1280, 800],
    [480, 800],
  ] as const) {
    await page.viewport(width, height);
    expect(document.documentElement.scrollWidth, `${name} at ${width}`).toBeLessThanOrEqual(width);
  }
});
