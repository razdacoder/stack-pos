// @vitest-environment jsdom
// covers: spec 0010 AC-1, AC-7, AC-9 to AC-15 on the real screens, with a till core that prints on a list.
import { DEFAULT_PRINTER_SETTINGS } from '@stackpos/core';
import { StackposUiProvider } from '@stackpos/ui';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.js';
import { tillModules } from '../modules/registry.js';
import { FakeCore, SELLING_MODULE } from '../selling/fake-core.js';
import { ASK_AGAIN_MS } from '../selling/SaleProvider.js';
import { FakeSync, status } from '../sync-status/status.fixture.js';

const tauri = vi.hoisted(() => ({ core: undefined as unknown as FakeCore }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: (event: string, onEvent: () => void) => tauri.core.listen(event, onEvent),
}));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (name: string, args: { args: Record<string, unknown> }) => tauri.core.invoke(name, args),
}));

let core: FakeCore;
const PRINTER = {
  ...DEFAULT_PRINTER_SETTINGS,
  connection: { type: 'network', host: '192.168.1.50', port: 9100 },
} as const;

beforeAll(async () => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  window.matchMedia ??= (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }) as never;
  await tillModules[SELLING_MODULE]?.screens();
});
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-24T10:00:00.000Z') });
  core = new FakeCore();
  core.printer = PRINTER as typeof core.printer;
  tauri.core = core;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const answers = async () => {
  for (let i = 0; i < 8; i++) await act(() => vi.advanceTimersByTimeAsync(0));
};
const press = async (name: string | RegExp, within_: HTMLElement = document.body) => {
  fireEvent.click(within(within_).getByRole('button', { name }));
  await answers();
};
const open = async (who = 'Bola') => {
  render(
    <StackposUiProvider density="touch" mode="light">
      <App source={new FakeSync(status())} />
    </StackposUiProvider>,
  );
  await answers();
  await press(who);
  for (const key of '482915') fireEvent.keyDown(window, { key });
  await answers();
};
const sell = async () => {
  await press('Add Soap');
  await press('Pay');
  for (const key of ['1', '0', '0']) await press(key);
  await press('Take payment');
};
const receiptState = () => screen.getByRole('status', { name: 'Receipt' }).textContent;
const sees = (text: string | RegExp) => screen.queryByText(text) !== null;

describe('after a sale', () => {
  it('opens the drawer, prints one receipt, and marks the next one as a copy', async () => {
    await open();
    await sell();
    expect(core.printed).toEqual(['drawer', 'receipt ₦100.00']);
    expect(receiptState()).toBe('Receipt printed');
    await press('Print again');
    expect(core.printed.slice(2)).toEqual(['copy ₦100.00']);
    await press('New sale');
    expect(sees('Receipt printed')).toBe(false);
  });

  it('says it was sent when the printer can not confirm it', async () => {
    core.outcome = 'sent';
    await open();
    await sell();
    expect(receiptState()).toBe('Receipt sent to the printer');
  });

  it('says what is wrong, and tries again without calling it a copy', async () => {
    core.printerTrouble = 'printer_no_paper';
    await open();
    await sell();
    expect(sees('Give change') || sees('No change to give')).toBe(true);
    expect(receiptState()).toContain('The printer is out of paper.');
    expect(sees("The drawer didn't open. Use its key.")).toBe(true);
    core.printerTrouble = null;
    await press('Try the drawer again');
    await press('Try again');
    expect(core.printed).toEqual(['drawer', 'receipt ₦100.00']);
    expect(sees("The drawer didn't open. Use its key.")).toBe(false);
    expect(receiptState()).toBe('Receipt printed');
  });

  it.each([
    ['printer_unreachable', /can't reach the printer/],
    ['printer_cover_open', /cover is open/],
    ['printer_error', /reported an error/],
    ['printer_busy', /Too many prints are waiting/],
  ])('has plain words for %s, and lets the next sale start (AC-9, AC-10)', async (code, words) => {
    core.printerTrouble = code;
    await open();
    await sell();
    expect(core.orders.size).toBe(1);
    expect(receiptState()).toMatch(words);
    await press('New sale');
    expect(screen.queryByRole('status', { name: 'Receipt' })).toBeNull();
    await press('Add Soap');
  });

  it('prints only when asked with automatic receipts off, and still says the drawer is stuck', async () => {
    core.printer = { ...core.printer!, autoPrint: false };
    core.printerTrouble = 'printer_unreachable';
    await open();
    await sell();
    expect(receiptState()).toBe('');
    expect(sees("The drawer didn't open. Use its key.")).toBe(true);
    core.printerTrouble = null;
    await press('Print receipt');
    expect(core.printed).toEqual(['receipt ₦100.00']);
  });

  it('keeps the message but takes the button away when it is too late for the drawer', async () => {
    core.printerTrouble = 'printer_unreachable';
    await open();
    await sell();
    core.printerTrouble = null;
    core.printer = { ...core.printer!, drawer: 'none' };
    await press('Try the drawer again');
    expect(sees("The drawer didn't open. Use its key.")).toBe(true);
    expect(screen.queryByRole('button', { name: 'Try the drawer again' })).toBeNull();
  });

  it('lets the next sale start while a receipt still prints, and shows nothing of the old one', async () => {
    const invoke = core.invoke;
    const finish: (() => void)[] = [];
    core.invoke = async (name, args) => {
      if (name === 'print_receipt') await new Promise<void>((resolve) => finish.push(resolve));
      return invoke(name, args);
    };
    await open();
    await sell();
    expect(receiptState()).toBe('Printing the receipt');
    await press('New sale');
    await sell();
    finish[0]?.();
    await answers();
    expect(receiptState()).toBe('Printing the receipt');
    finish[1]?.();
    await answers();
    expect(receiptState()).toBe('Receipt printed');
  });

  it('shows nothing and asks for nothing while no printer is set up', async () => {
    core.printer = null;
    await open();
    await sell();
    expect(core.printed).toEqual([]);
    expect(screen.queryByRole('status', { name: 'Receipt' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Printer: Not set up' })).toBeTruthy();
  });

  it('prints once when the answer about the sale was lost, also with the till locked meanwhile', async () => {
    core.commit = 'lose_answer';
    core.answersAboutOrders = false;
    await open();
    await sell();
    expect(core.printed).toEqual([]);
    await press('Lock');
    core.answersAboutOrders = true;
    await act(() => vi.advanceTimersByTimeAsync(ASK_AGAIN_MS));
    await answers();
    expect(core.printed).toEqual(['drawer', 'receipt ₦100.00']);
  });
});

describe('the status bar', () => {
  it('opens the drawer for those who may, and for nobody else', async () => {
    await open('Ada');
    await press('Open drawer');
    expect(core.printed).toEqual(['drawer']);
    expect(sees('The drawer was opened. It is noted under your name.')).toBe(true);
    await press('Lock');
    // Whoever logs in next did not open it.
    expect(sees('The drawer was opened. It is noted under your name.')).toBe(false);
    await press('Bola');
    for (const key of '482915') fireEvent.keyDown(window, { key });
    await answers();
    expect(screen.queryByRole('button', { name: 'Open drawer' })).toBeNull();
  });

  it('takes the good news away by itself, and keeps a problem until it is closed', async () => {
    await open('Ada');
    await press('Open drawer');
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(sees(/The drawer was opened/)).toBe(false);

    core.printerTrouble = 'printer_no_paper';
    await press('Open drawer');
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(sees(/The drawer didn't open/)).toBe(true);
    await press(/^Dismiss/);
    expect(sees(/The drawer didn't open/)).toBe(false);
  });

  it('never shows the next person an answer that came after the lock', async () => {
    const invoke = core.invoke;
    let answer = (): void => undefined;
    core.invoke = async (name, args) => {
      if (name === 'open_drawer') await new Promise<void>((resolve) => (answer = resolve));
      return invoke(name, args);
    };
    await open('Ada');
    await press('Open drawer');
    await press('Lock');
    answer();
    await answers();
    expect(sees(/The drawer was opened/)).toBe(false);
  });

  it('lists the last sales, and prints one of them again', async () => {
    await open();
    await sell();
    await press('New sale');
    await sell();
    await press('New sale');
    await press('Receipts');
    const dialog = screen.getByRole('dialog', { name: 'Receipts' });
    const rows = within(dialog).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual(['T01-000002', 'T01-000001']);
    await press('Print T01-000001', dialog);
    expect(core.printed.at(-1)).toBe('copy ₦100.00');
    expect(within(dialog).getByText('T01-000001: Printed, marked as a copy.')).toBeTruthy();
    core.printerTrouble = 'printer_cover_open';
    await press('Print T01-000002', dialog);
    expect(within(dialog).getByText("T01-000002: The printer's cover is open.")).toBeTruthy();
  });

  it('says so when there are no sales yet, and lists them without Print while no printer is set up', async () => {
    core.printer = null;
    await open();
    await press('Receipts');
    expect(sees('No sales yet')).toBe(true);
    await press(/^Close/, screen.getByRole('dialog', { name: 'Receipts' }));
    await sell();
    await press('New sale');
    await press('Receipts');
    const dialog = screen.getByRole('dialog', { name: 'Receipts' });
    expect(within(dialog).getByText('T01-000001')).toBeTruthy();
    expect(within(dialog).getByText('No printer is set up')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: /^Print/ })).toBeNull();
  });

  it('offers to read the last sales again when that failed', async () => {
    await open();
    await sell();
    await press('New sale');
    core.answersAboutOrders = false;
    await press('Receipts');
    const dialog = screen.getByRole('dialog', { name: 'Receipts' });
    core.answersAboutOrders = true;
    await press('Try again', dialog);
    expect(within(dialog).getByText('T01-000001')).toBeTruthy();
  });
});

describe('the Printer dialog', () => {
  const dialog = () => screen.getByRole('dialog', { name: 'Printer' });
  const type = (label: string, value: string) =>
    fireEvent.change(within(dialog()).getByLabelText(label), { target: { value } });

  it('tests what is typed before it is saved, then saves it', async () => {
    core.printer = null;
    await open('Ada');
    await press('Printer: Not set up');
    await press('Save', dialog());
    expect(within(dialog()).getByText("Enter the printer's address.")).toBeTruthy();
    const asked = vi.spyOn(core, 'invoke');
    core.invoke = asked as never;
    type('Address', ' 192.168.1.7 ');
    await press('Test print', dialog());
    const test = asked.mock.calls.find(([name]) => name === 'test_print');
    expect(test?.[1].args['settings']).toMatchObject({ connection: { host: '192.168.1.7', port: 9100 }, dots: 576 });
    await press('Save', dialog());
    expect(core.printer).toMatchObject({ connection: { type: 'network', host: '192.168.1.7' }, autoPrint: true });
    expect(screen.getByRole('button', { name: 'Printer' })).toBeTruthy();
  });

  it('offers what the computer knows, and plain text for a slow port', async () => {
    await open('Ada');
    await press('Printer');
    fireEvent.click(within(dialog()).getByRole('radio', { name: /Serial port or Bluetooth/ }));
    await answers();
    await press('/dev/ttyUSB0', dialog());
    await press('Use plain text', dialog());
    expect(within(dialog()).queryByRole('button', { name: 'Use plain text' })).toBeNull();
    await press('Save', dialog());
    expect(core.printer).toMatchObject({
      connection: { type: 'serial', port: '/dev/ttyUSB0', baud: 9600 },
      mode: 'text',
    });
  });

  it('picks a printer of this computer, and says which one is the usual one (AC-6)', async () => {
    await open('Ada');
    await press('Printer');
    fireEvent.click(within(dialog()).getByRole('radio', { name: /Installed on this computer/ }));
    await answers();
    await press('Save', dialog());
    expect(within(dialog()).getByText('Choose a printer.')).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('combobox', { name: /^Printer/ }));
    await answers();
    fireEvent.click(screen.getByRole('option', { name: 'Till_Printer (default)' }));
    await answers();
    await press('Save', dialog());
    expect(core.printer).toMatchObject({ connection: { type: 'system', name: 'Till_Printer' } });
  });

  it('keeps the form open with what was typed when the till refuses it, and forgets it once closed', async () => {
    const invoke = core.invoke;
    core.invoke = async (name, args) => {
      if (name === 'save_printer_settings') throw { code: 'printer_address_invalid', message: '' };
      return invoke(name, args);
    };
    await open('Ada');
    await press('Printer');
    type('Address', '8.8.8.8');
    await press('Save', dialog());
    expect(within(dialog()).getByText(/on the shop's own network/)).toBeTruthy();
    const address = () => within(dialog()).getByLabelText<HTMLInputElement>('Address').value;
    expect(address()).toBe('8.8.8.8');
    await press(/^Close/, dialog());
    await press('Printer');
    expect(address()).toBe('192.168.1.50');
  });

  it('tells a cashier that no printer is set up', async () => {
    core.printer = null;
    await open();
    await press('Printer: Not set up');
    expect(within(dialog()).getByText('No printer is set up')).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: 'Test print' })).toBeNull();
  });

  it('only shows the settings to a cashier, who may still test them', async () => {
    await open();
    await press('Printer');
    expect(within(dialog()).getByText('192.168.1.50, port 9100')).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: 'Save' })).toBeNull();
    core.printerTrouble = 'printer_unreachable';
    await press('Test print', dialog());
    expect(within(dialog()).getByText(/The till can't reach the printer/)).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: 'Open drawer' })).toBeNull();
  });
});
