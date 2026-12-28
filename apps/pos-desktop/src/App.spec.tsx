// @vitest-environment jsdom
// covers: spec 0008 AC-2, AC-3, AC-22, AC-23, AC-24, AC-25 (each till state shows its own screen, and what the person
// can do there reaches the till core).
import { StackposUiProvider } from '@stackpos/ui';
import type { CommandError } from '@stackpos/core';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';
import { TillCommandError } from './lib/commands.js';
import { FakeSync, status, TILL } from './sync-status/status.fixture.js';

vi.mock('@tauri-apps/api/event', () => ({ listen: () => Promise.resolve(() => undefined) }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: (name: string) =>
    Promise.resolve(
      {
        module_state: { rows: [] },
        sellable_items: { items: [] },
        list_staff: {
          staff: [
            { userId: '019b5000-0000-7000-8000-000000000009', name: 'Bola', roleKey: 'cashier', permissions: [] },
          ],
        },
        log_out: {},
      }[name],
    ),
}));

beforeAll(() => {
  // jsdom has no modal dialogs.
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
});
afterEach(cleanup);

const refused = (code: string) => new TillCommandError({ code, message: `core says ${code}` } as CommandError);
const show = async (source: FakeSync) => {
  render(
    <StackposUiProvider density="touch" mode="light">
      <App source={source} />
    </StackposUiProvider>,
  );
  await act(async () => undefined);
};
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
};
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const unpaired = status({ state: 'unpaired', till: undefined, ready: false, online: false });

describe('pairing', () => {
  it('sends the address and the plain code, then shows the download', async () => {
    const source = new FakeSync(unpaired, { pair: status({ ready: false }) });
    await show(source);
    expect(title()).toBe('Set up this till');
    type(/Server address/, 'shop.example.com');
    type(/Pairing code/, ' k7qp 3wmx ');
    await press('Pair this till');
    expect(source.calls).toEqual([['pair', 'shop.example.com', 'K7QP3WMX']]);
    expect(title()).toBe('Getting your products');
  });

  it('stops a code that cannot be one before asking the server', async () => {
    const source = new FakeSync(unpaired);
    await show(source);
    await press('Pair this till');
    expect(screen.getAllByText('Enter the address of your Stackpos server.')).not.toHaveLength(0);
    type(/Server address/, 'shop.example.com');
    type(/Pairing code/, 'K7QP');
    await press('Pair this till');
    expect(screen.getAllByText(/A pairing code has 8 letters and numbers/)).not.toHaveLength(0);
    expect(source.calls).toEqual([]);
  });

  it.each([
    ['pairing_code_invalid', /That code did not work/],
    ['address_needs_https', /needs a secure connection/],
    ['server_unreachable', /No Stackpos server answered/],
    ['too_many_requests', /Too many tries/],
    ['something_new', /core says something_new/],
  ])('explains %s and keeps what was typed', async (code, words) => {
    const source = new FakeSync(unpaired);
    source.failure = refused(code);
    await show(source);
    type(/Server address/, 'shop.example.com');
    type(/Pairing code/, 'K7QP3WMX');
    await press('Pair this till');
    expect(screen.getAllByText(words)).not.toHaveLength(0);
    expect(screen.getByLabelText<HTMLInputElement>(/Server address/).value).toBe('shop.example.com');
    expect(screen.getByLabelText<HTMLInputElement>(/Pairing code/).value).toBe('K7QP-3WMX');
  });

  it('keeps selling when the server forgot the till, and offers to pair again', async () => {
    const forgotten = status({ block: 'till_unknown' });
    const source = new FakeSync(forgotten, { pair: status({ till: { ...TILL, code: 'T02' } }) });
    await show(source);
    expect(title()).toBe('Who is selling?');
    await press('Pair again');
    expect(title()).toBe('Pair this till again');
    await press('Go back to selling');
    expect(title()).toBe('Who is selling?');
    await press('Pair again');
    type(/Pairing code/, 'K7QP3WMX');
    await press('Pair this till');
    expect(source.calls).toEqual([['pair', TILL.serverUrl, 'K7QP3WMX']]);
    expect(screen.getByText('Front counter (T02)')).toBeTruthy();
  });
});

describe('a till that can not sell', () => {
  it('says how many sales a switched off till still holds, and offers to pair again', async () => {
    await show(new FakeSync(status({ state: 'locked', ready: false, unsentSales: 3 })));
    expect(title()).toBe('This till was switched off');
    expect(screen.getByText(/3 sales still have to be sent/)).toBeTruthy();
    expect(screen.getByText(/final upload for 24 hours/)).toBeTruthy();
    await press('Pair this till again');
    expect(screen.getByRole('form', { name: 'Pair this till' })).toBeTruthy();
  });

  it('puts lost data aside only after someone confirms', async () => {
    const lost = status({ state: 'store_unreadable', till: undefined, lostTillCode: 'T01', lostUnsentSales: 2 });
    const source = new FakeSync(lost, { resetStore: unpaired });
    await show(source);
    expect(screen.getByText(/Till T01\. 2 sales had not been sent/)).toBeTruthy();
    await press('Keep the old file and start again');
    expect(source.calls).toEqual([]);
    const dialog = screen.getByRole('alertdialog');
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Start again' }));
    });
    expect(source.calls).toEqual([['resetStore']]);
    expect(title()).toBe('Set up this till');
  });

  it('says so when it does not know what was lost', async () => {
    await show(new FakeSync(status({ state: 'store_unreadable', till: undefined })));
    expect(screen.getAllByText(/could not tell whether/)).not.toHaveLength(0);
  });

  it('offers another try when the password store does not answer', async () => {
    const source = new FakeSync(status({ state: 'keychain_unavailable', till: undefined }));
    await show(source);
    await press('Try again');
    expect(source.calls).toEqual([['syncNow']]);
    expect(screen.getByText("It still doesn't answer.")).toBeTruthy();
    source.changed(status());
    await act(async () => undefined);
    expect(title()).toBe('Who is selling?');
  });
});

describe('the status bar', () => {
  it('always shows the connection and the unsent sales, and follows the change event', async () => {
    const source = new FakeSync(status());
    await show(source);
    const bar = screen.getByRole('status', { name: 'Sync status' });
    expect(bar.textContent).toContain('Online');
    expect(bar.textContent).toContain('All sales sent');
    source.changed(status({ online: false, unsentSales: 2 }));
    await act(async () => undefined);
    expect(bar.textContent).toContain('Offline');
    expect(bar.textContent).toContain('2 sales not sent');
  });

  it('shows the details, syncs now, and changes the server address', async () => {
    const source = new FakeSync(status({ lastError: 'The server took too long', clockDriftMs: 7 * 60_000 }));
    await show(source);
    await press('Sync details');
    const dialog = screen.getByRole('dialog');
    for (const words of ['The server took too long', '7 minutes ahead', TILL.serverUrl, '0.1.0', 'Never']) {
      expect(dialog.textContent).toContain(words);
    }
    await press('Sync now');
    await press('Change server address');
    source.failure = refused('server_unreachable');
    type(/Server address/, 'new.example.com');
    await press('Save address');
    expect(screen.getAllByText(/No Stackpos server answered/)).not.toHaveLength(0);
    source.failure = null;
    await press('Save address');
    expect(source.calls).toEqual([
      ['syncNow'],
      ['setServerAddress', 'new.example.com'],
      ['setServerAddress', 'new.example.com'],
    ]);
    expect(screen.getByRole('button', { name: 'Change server address' })).toBeTruthy();
  });
});

it('says so when the till core never answers', async () => {
  const source = new FakeSync(status());
  source.load = () => Promise.reject(refused('store_failed'));
  await show(source);
  expect(screen.getByText(/Could not reach the till core: core says store_failed/)).toBeTruthy();
});
