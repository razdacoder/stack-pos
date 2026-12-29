// @vitest-environment jsdom
// covers: spec 0010 AC-17 (edit what receipts say about a branch, and what someone else saved first).
import type { BranchDetails } from '@stackpos/core';
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fillInJsdom, misnamedButtons, press, show, type } from '../shared/testing';
import { BranchesPage, type BranchesActions } from './BranchesPage';

beforeAll(fillInJsdom);
afterEach(cleanup);

const yaba: BranchDetails = {
  id: 'b1',
  code: 'YAB',
  name: 'Yaba',
  address: '12 Herbert Macaulay Way',
  phoneNumber: null,
  receiptFooter: null,
  version: '7',
};

const saving = () => vi.fn<BranchesActions['save']>(async () => ({ ok: true, data: { ...yaba, version: '8' } }));

function open(branches: BranchDetails[] | null, save = saving()) {
  const actions = { save, refresh: vi.fn<BranchesActions['refresh']>(async () => {}) };
  show(<BranchesPage branches={branches} businessName="Ada Stores" actions={actions} />);
  return actions;
}
const valueOf = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label).value;
const shown = (text: string | RegExp) => screen.queryAllByText(text).length > 0;

describe('the branches page', () => {
  it('saves the whole form at the version it was opened with, and previews it while typing', async () => {
    const { save, refresh } = open([yaba]);
    type(/^Phone/, '0803 000 0000');
    type(/^Receipt footer/, 'Thank you  \nNo refunds');
    expect(shown('Tel: 0803 000 0000')).toBe(true);
    expect(shown(/20 of 300 characters, 2 of 6 lines/)).toBe(true);
    await press('Save Yaba');
    expect(save).toHaveBeenCalledWith({
      id: 'b1',
      version: '7',
      name: 'Yaba',
      address: '12 Herbert Macaulay Way',
      phoneNumber: '0803 000 0000',
      receiptFooter: 'Thank you\nNo refunds',
    });
    expect(shown('Saved')).toBe(true);
    expect(refresh).toHaveBeenCalled();
    // The next save starts from the new version.
    await press('Save Yaba');
    expect(save.mock.lastCall?.[0].version).toBe('8');
    expect(misnamedButtons()).toEqual([]);
  });

  it('sends nothing that the server would refuse', async () => {
    const { save } = open([yaba]);
    type(/^Name/, ' ');
    type(/^Receipt footer/, '1\n2\n3\n4\n5\n6\n7');
    await press('Save Yaba');
    expect(save).not.toHaveBeenCalled();
    expect([shown('Enter a name'), shown('Use at most 6 lines')]).toEqual([true, true]);
  });

  it('shows both versions when someone else saved first, and lets either win', async () => {
    const theirs = { ...yaba, name: 'Yaba Main', address: null, version: '9' };
    const save = vi.fn<BranchesActions['save']>(async ({ version }) =>
      version === '9'
        ? { ok: true, data: { ...theirs, version: '10' } }
        : { ok: false, code: 'branch_changed', message: '', current: theirs },
    );
    open([yaba], save);
    type(/^Name/, 'Yaba Two');
    await press('Save Yaba');
    expect(valueOf(/^Name/)).toBe('Yaba Two');
    expect([shown('Now saved: Yaba Main'), shown('Now saved: none')]).toEqual([true, true]);
    await press('Take theirs');
    expect([valueOf(/^Name/), valueOf(/^Address/)]).toEqual(['Yaba Main', '']);
    expect(shown(/Now saved/)).toBe(false);
    await press('Save Yaba Main');
    expect(save.mock.lastCall?.[0]).toMatchObject({ version: '9', name: 'Yaba Main' });
  });

  it('keeps what was typed when the server does not answer', async () => {
    open([yaba], saving().mockResolvedValue({ ok: false, code: 'unreachable', message: '' }));
    type(/^Address/, 'Somewhere else');
    await press('Save Yaba');
    expect(shown(/What you typed is still here/)).toBe(true);
    expect(valueOf(/^Address/)).toBe('Somewhere else');
  });

  it('has a form for each branch, and says when none could be read', async () => {
    open([yaba, { ...yaba, id: 'b2', code: 'IKJ', name: 'Ikeja' }]);
    const second = within(screen.getByRole('region', { name: 'Ikeja (IKJ)' }));
    expect(second.getByRole('button', { name: 'Save Ikeja' })).toBeTruthy();
    cleanup();
    const { refresh } = open(null);
    await press('Try again');
    expect(refresh).toHaveBeenCalled();
  });
});
