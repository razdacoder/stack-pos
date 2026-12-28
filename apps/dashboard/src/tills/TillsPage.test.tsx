// @vitest-environment jsdom
// covers: spec 0008 AC-26 (every till with its health, and add, new code, switch off, final upload and retry) and
// AC-1 (the code is shown once).
import type { TillView } from '@stackpos/core';
import { StackposUiProvider } from '@stackpos/ui';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { misnamedButtons } from '../shared/testing';
import type { TillsPageData } from './tills-api';
import { TillsPage, type TillsActions } from './TillsPage';

const NOW = '2026-12-24T12:00:00.000Z';
const branch = { id: 'b1', name: 'Yaba', code: 'YAB' };
const till = (change: Partial<TillView> = {}): TillView => ({
  id: 't1',
  code: 'T01',
  name: 'Front counter',
  branch,
  state: 'active',
  codeExpiresAt: null,
  pairedAt: '2026-12-20T12:00:00.000Z',
  lastSeenAt: '2026-12-24T11:55:00.000Z',
  lastPushAt: null,
  lastPullAt: null,
  unsentCount: 0,
  oldestUnsentAt: null,
  appVersion: '0.1.0',
  os: 'windows',
  clockDriftMs: 0,
  parkedCount: 0,
  recoveryUntil: null,
  replacedByCode: null,
  ...change,
});
const page = (...tills: TillView[]): TillsPageData => ({ tills, branches: [branch], now: NOW });

function setup(data: TillsPageData | null) {
  const code = { pairingCode: 'K7QP-3WMX', expiresAt: '2026-12-24T12:15:00.000Z' };
  const actions = {
    add: vi.fn<TillsActions['add']>(async () => ({
      ok: true,
      data: { till: till({ id: 't9', name: 'Back office', state: 'waiting' }), ...code },
    })),
    newCode: vi.fn<TillsActions['newCode']>(async () => ({ ok: true, data: code })),
    revoke: vi.fn<TillsActions['revoke']>(async () => ({ ok: true, data: till({ state: 'revoked' }) })),
    allowUpload: vi.fn<TillsActions['allowUpload']>(async () => ({ ok: true, data: { recoveryUntil: NOW } })),
    retryParked: vi.fn<TillsActions['retryParked']>(async () => ({ ok: true, data: { applied: 1, stillParked: 1 } })),
    refresh: vi.fn<TillsActions['refresh']>(async () => {}),
  };
  const ui = (now: TillsPageData | null) => (
    <StackposUiProvider density="compact" mode="light">
      <TillsPage data={now} actions={actions} />
    </StackposUiProvider>
  );
  const { rerender } = render(ui(data));
  return { actions, show: (next: TillsPageData | null) => rerender(ui(next)) };
}

const press = async (name: string | RegExp, within_: ReturnType<typeof within> = screen) => {
  await act(async () => {
    fireEvent.click(within_.getByRole('button', { name }));
  });
};
const row = (name: RegExp) => screen.getByRole('row', { name });
const buttons = (name: RegExp) =>
  within(row(name))
    .queryAllByRole('button')
    .map((button) => button.textContent);

// jsdom has no modal dialogs.
beforeAll(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});

describe('TillsPage', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('names every button by the words on it, in every state', () => {
    setup(
      page(
        till({ parkedCount: 2 }),
        till({ id: 't2', name: 'Bar', state: 'waiting' }),
        till({ id: 't3', name: 'Kiosk', state: 'code_expired' }),
        till({ id: 't4', name: 'Old till', state: 'revoked' }),
      ),
    );
    expect(misnamedButtons()).toEqual([]);
  });

  it('shows how each till is doing', () => {
    setup(
      page(
        till(),
        till({
          id: 't2',
          code: 'T02',
          name: 'Bar',
          unsentCount: 4,
          oldestUnsentAt: '2026-12-23T10:00:00.000Z',
          clockDriftMs: 420_000,
          parkedCount: 2,
        }),
      ),
    );
    const well = row(/Front counter/).textContent;
    for (const words of ['T01, Yaba', 'Active', '5 minutes ago', 'None', 'Version 0.1.0, windows', 'Clock right']) {
      expect(well).toContain(words);
    }
    const ill = row(/Bar/).textContent;
    for (const words of ['4', 'Oldest waited 26 hours', 'Clock 7 minutes ahead', '2 changes kept back']) {
      expect(ill).toContain(words);
    }
  });

  it.each([
    ['waiting', ['New code', 'Switch off']],
    ['code_expired', ['New code', 'Switch off']],
    ['active', ['Switch off']],
    ['revoked', ['Allow final upload']],
    ['upload_allowed', []],
    ['replaced', []],
  ] as const)('offers a till that is %s only what the server would allow', (state, labels) => {
    setup(page(till({ state })));
    expect(buttons(/Front counter/)).toEqual(labels);
  });

  it('adds a till, shows its code once, and says when it is paired', async () => {
    const { actions, show } = setup(page());
    await press('Add your first till');
    await press('Add till');
    expect(actions.add).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: ' Back office ' } });
    await press('Add till');
    expect(actions.add).toHaveBeenCalledWith({ name: 'Back office', branchId: 'b1' });
    expect(screen.getByRole('status', { name: 'Pairing code' }).textContent).toBe('K7QP-3WMX');
    show(page(till({ id: 't9', name: 'Back office' })));
    expect(screen.getByText('Back office is paired')).toBeDefined();
    await press('Done');
    expect(screen.queryByText('K7QP-3WMX')).toBeNull();
  });

  it('keeps the form open with the reason when the till is refused', async () => {
    const { actions } = setup(page());
    actions.add.mockResolvedValue({ ok: false, code: 'branch_unknown', message: 'No such branch' });
    await press('Add a till');
    fireEvent.change(screen.getByLabelText(/Name/), { target: { value: 'Bar' } });
    await press('Add till');
    expect(screen.getByText('That branch is closed or gone. Pick another one.')).toBeDefined();
  });

  it('switches a till off only after a confirmation that names what is unsent', async () => {
    const { actions } = setup(page(till({ unsentCount: 3 })));
    await press('Switch off, Front counter');
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).toContain('3 unsent sales');
    expect(actions.revoke).not.toHaveBeenCalled();
    await press('Switch off', within(dialog));
    expect(actions.revoke).toHaveBeenCalledWith('t1');
    expect(screen.getByText('Front counter is switched off')).toBeDefined();
    expect(actions.refresh).toHaveBeenCalled();
  });

  it('allows a final upload after a confirmation', async () => {
    const { actions } = setup(page(till({ state: 'revoked' })));
    await press('Allow final upload, Front counter');
    await press('Allow final upload', within(screen.getByRole('alertdialog')));
    expect(actions.allowUpload).toHaveBeenCalledWith('t1');
  });

  it('retries what was kept back and says how it went', async () => {
    const { actions } = setup(page(till({ parkedCount: 2 })));
    await press('Try kept back again, Front counter');
    expect(actions.retryParked).toHaveBeenCalledWith('t1');
    expect(screen.getByText('Front counter: 1 change applied, 1 change still kept back')).toBeDefined();
  });

  it('explains a refusal and reloads the list', async () => {
    const { actions } = setup(page(till({ state: 'code_expired' })));
    actions.newCode.mockResolvedValue({ ok: false, code: 'till_already_paired', message: 'x' });
    await press('New code, Front counter');
    expect(screen.getByText('This till was just paired, so it needs no code.')).toBeDefined();
    expect(actions.refresh).toHaveBeenCalled();
  });

  it('says so when the tills could not be loaded, or there is no branch to add one to', async () => {
    const { actions, show } = setup(null);
    expect(screen.getByText('The tills could not be loaded')).toBeDefined();
    await press('Try again');
    expect(actions.refresh).toHaveBeenCalled();
    show({ ...page(), branches: [] });
    expect(screen.getByText('Add a branch first. Every till belongs to one.')).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Add a till' })).toBeNull();
  });

  it('keeps itself fresh while it is open', () => {
    vi.useFakeTimers();
    const { actions } = setup(page(till()));
    vi.advanceTimersByTime(30_000);
    expect(actions.refresh).toHaveBeenCalledTimes(2);
  });
});
