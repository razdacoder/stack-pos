// covers: spec 0005 AC-1, AC-12 (the till renders on the kit in a real browser with the real stylesheet).
// Outside Tauri the core command fails, so the screen must still render and say so.
import { DEFAULT_PRINTER_SETTINGS } from '@stackpos/core';
import { StackposUiProvider } from '@stackpos/ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import './styles.css';
import { App } from './App';
import { FakeCore, item } from './selling/fake-core.js';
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

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
// A card is pressed anywhere on it: its button is only there for the keyboard and screen readers.
const card = (text: string) => page.getByText(text, { exact: true });
const fits = async (step: string) => {
  for (const [width, height] of [
    [480, 800],
    [1280, 800],
  ] as const) {
    await page.viewport(width, height);
    expect(document.documentElement.scrollWidth, `${step} at ${width}`).toBeLessThanOrEqual(width);
    const shots = import.meta.env['VITE_SHOTS'] as string | undefined;
    if (shots) await page.screenshot({ path: `${shots}/${step}-${width}.png` });
    // The page itself never scrolls: only the products and the cart do, so Pay is always in view.
    expect(document.documentElement.scrollHeight, `${step} at ${width}`).toBeLessThanOrEqual(height);
  }
};
const start = (core: FakeCore) => {
  mockIPC((name, args) => core.invoke(name, args as { args: Record<string, unknown> }), { shouldMockEvents: true });
  const host = document.createElement('div');
  document.body.append(host);
  createRoot(host).render(
    <StackposUiProvider density="touch" mode="light">
      <App source={new FakeSync(status())} />
    </StackposUiProvider>,
  );
};

// covers: spec 0009 AC-16, AC-18, AC-20 (each step of a sale fits the window, with nothing cut off).
test('selling, from the names to the change, fits the window', async () => {
  const core = new FakeCore();
  const vat = { taxRateId: '019b5000-0000-7000-8000-000000000090', name: 'VAT', rateBp: 750, inclusive: false };
  const names = ['Bottled water 75cl', 'Hand soap', 'Rice, long grain', 'Vegetable oil 1L', 'Exercise book'];
  core.items = Array.from({ length: 200 }, (_, index) =>
    item(index + 1, {
      productName: `${names[index % names.length]}${index < names.length ? '' : ` no. ${index}`}`,
      unitPrice: 15_000 + index * 5_000,
      taxes: index % 2 === 0 ? [vat] : [],
    }),
  );
  start(core);
  await expect.element(card('Bola')).toBeVisible();
  await fits('names');
  await card('Bola').click();
  await fits('pin');
  for (const key of '482915') await button(key).click();
  await expect.element(card('Hand soap')).toBeVisible();
  await fits('empty');
  for (const name of names) await card(name).click();
  await button('One more Hand soap').click();
  await fits('cart');
  await button('Pay').click();
  for (const key of '5000') await button(key).click();
  await fits('payment');
  await button('Take payment').click();
  await expect.element(page.getByText('Give change')).toBeVisible();
  await fits('done');
  await button('New sale').click();
  await expect.element(page.getByText('Press a product to start a sale.')).toBeVisible();
});

// covers: spec 0010 AC-7, AC-10, AC-13, AC-15 (the printer's screens fit the window, with nothing cut off).
test('the printer screens fit the window', async () => {
  const core = new FakeCore();
  core.items = [item(1, { productName: 'Hand soap', unitPrice: 15_000 })];
  core.printer = {
    ...DEFAULT_PRINTER_SETTINGS,
    connection: { type: 'network', host: '192.168.1.50', port: 9100 },
  } as typeof core.printer;
  core.printerTrouble = 'printer_no_paper';
  start(core);
  await card('Ada').click();
  for (const key of '482915') await button(key).click();
  await card('Hand soap').click();
  await fits('printer-bar');
  await button('Pay').click();
  for (const key of '200') await button(key).click();
  await button('Take payment').click();
  await expect.element(page.getByText(/out of paper/)).toBeVisible();
  await expect.element(button('Try the drawer again')).toBeVisible();
  await fits('receipt-failed');
  core.printerTrouble = null;
  await button('Try the drawer again').click();
  await button('Try again').click();
  await expect.element(page.getByText('Receipt printed')).toBeVisible();
  await fits('receipt-printed');
  await button('New sale').click();
  await button('Receipts').click();
  await expect.element(button(/^Print /).first()).toBeVisible();
  await fits('receipts');
  await button('Close').click();
  await button(/^Printer/).click();
  await expect.element(button('Save')).toBeVisible();
  await fits('printer-network');
  for (const [step, kind] of [
    ['printer-installed', /^Installed/],
    ['printer-serial', /^Serial/],
  ] as const) {
    await page.getByRole('radio', { name: kind }).click();
    await fits(step);
  }
});

// covers: spec 0010 AC-9, AC-15 (what the drawer button says never covers a button that takes money).
test.each([
  ['a failure', 'printer_no_paper', /The drawer didn't open/],
  ['a success', null, /The drawer was opened/],
] as const)('%s of the drawer button leaves Pay in reach', async (_, trouble, words) => {
  const core = new FakeCore();
  core.items = [item(1, { productName: 'Hand soap', unitPrice: 15_000 })];
  core.printer = {
    ...DEFAULT_PRINTER_SETTINGS,
    connection: { type: 'network', host: '192.168.1.50', port: 9100 },
  } as typeof core.printer;
  core.printerTrouble = trouble;
  start(core);
  await card('Ada').click();
  for (const key of '482915') await button(key).click();
  await card('Hand soap').click();
  await button('Open drawer').click();
  await expect.element(page.getByText(words)).toBeVisible();
  for (const [width, height] of [
    [480, 800],
    [1280, 800],
  ] as const) {
    await page.viewport(width, height);
    const pay = button('Pay').element();
    const { x, y, width: wide, height: high } = pay.getBoundingClientRect();
    for (const part of [0.05, 0.5, 0.95]) {
      const onTop = document.elementFromPoint(x + wide * part, y + high / 2);
      expect(pay.contains(onTop), `Pay at ${part} of its width, in a window of ${width}`).toBe(true);
    }
  }
  await fits(`drawer-${trouble ?? 'opened'}`);
});
