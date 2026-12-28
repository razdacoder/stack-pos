// @vitest-environment jsdom
// covers: spec 0009 AC-13 (add a cashier, reset a PIN, archive someone who left).
import type { StaffMember } from '@stackpos/core';
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fillInJsdom, misnamedButtons, press, show, type } from '../shared/testing';
import { StaffPage, type StaffActions } from './StaffPage';

beforeAll(fillInJsdom);
afterEach(cleanup);

const branch = { id: '019b5000-0000-7000-8000-0000000000b1', name: 'Yaba' };
const ada: StaffMember = {
  id: '019b5000-0000-7000-8000-000000000001',
  name: 'Ada',
  roleKey: 'owner',
  roleName: 'Owner',
  branches: [],
  hasPin: true,
};
const bola: StaffMember = {
  id: '019b5000-0000-7000-8000-000000000002',
  name: 'Bola',
  roleKey: 'cashier',
  roleName: 'Cashier',
  branches: [branch],
  hasPin: true,
};

function open(staff: StaffMember[], change: Partial<StaffActions> = {}) {
  const actions = {
    add: vi.fn<StaffActions['add']>(async () => ({ ok: true, data: bola })),
    resetPin: vi.fn<StaffActions['resetPin']>(async () => ({ ok: true, data: null })),
    archive: vi.fn<StaffActions['archive']>(async () => ({ ok: true, data: null })),
    refresh: vi.fn<StaffActions['refresh']>(async () => {}),
    ...change,
  };
  show(<StaffPage data={{ staff, branches: [{ ...branch, code: 'YAB' }] }} actions={actions} />);
  return actions;
}

describe('the staff page', () => {
  it('AC-13: adds a cashier to the only branch, under one ID however often it is sent', async () => {
    let answers = 0;
    const add = vi.fn<StaffActions['add']>(async () =>
      ++answers === 1 ? { ok: false, code: 'unreachable', message: '' } : { ok: true, data: bola },
    );
    const actions = open([ada], { add });
    await press('Add your first cashier');
    type(/^Name/, ' Bola ');
    type(/^PIN/, '123456');
    await press('Add cashier');
    expect(add).not.toHaveBeenCalled();

    type(/^PIN/, '26 07-13');
    await press('Add cashier');
    await press('Add cashier');
    const [first, second] = add.mock.calls.map(([cashier]) => cashier);
    expect(first).toMatchObject({ name: 'Bola', pin: '260713', branchIds: [branch.id] });
    expect(second?.id).toBe(first?.id);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(actions.refresh).toHaveBeenCalled();
  });

  it('AC-13: resets a PIN', async () => {
    const { resetPin } = open([ada, bola]);
    await press('Reset PIN, Bola');
    type(/^New PIN(?! for)/, '573820');
    await press('Set the new PIN');
    expect(resetPin).toHaveBeenCalledWith(bola.id, '573820');
    expect(screen.getByText('Bola has a new PIN')).toBeTruthy();
  });

  it.each([
    [true, 'Reset PIN'],
    [false, 'Set a PIN'],
  ])('names the PIN button by the words on it (hasPin %s)', (hasPin, words) => {
    open([ada, { ...bola, hasPin }]);
    expect(screen.getByRole('button', { name: `${words}, Bola` }).textContent).toContain(words);
  });

  it('names every button by the words on it', () => {
    open([ada, bola, { ...bola, id: '019b5000-0000-7000-8000-000000000003', name: 'Chidi', hasPin: false }]);
    expect(misnamedButtons()).toEqual([]);
  });

  it('AC-13: archives a cashier after asking, and never offers it for the owner', async () => {
    const { archive } = open([ada, bola]);
    expect(screen.queryByRole('button', { name: 'Archive Ada' })).toBeNull();
    await press('Archive Bola');
    expect(archive).not.toHaveBeenCalled();
    await press('Archive', within(screen.getByRole('alertdialog')));
    expect(archive).toHaveBeenCalledWith(bola.id);
  });
});
