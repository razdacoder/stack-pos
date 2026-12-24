// covers: spec 0007 AC-16 (every row of the sync rules but the repeat, which the server checks) and AC-17 at sync.
import { describe, expect, it } from 'vitest';
import { timestampSchema } from '../values/timestamp.js';
import { reconcileOrderCreate, reconcileOrderMove, type SyncedMove } from './reconcile.js';
import { BRANCH, cashier, manager, MANAGER_ID, order, sampleContext } from './workflow.spec-helpers.js';

const context = sampleContext();
const at = (minute: number) => timestampSchema.parse(`2026-12-24T10:${String(minute).padStart(2, '0')}:00.000Z`);
const settle = (current: string, from: string | undefined, to: string, extra: Partial<SyncedMove> = {}, paid = 0) =>
  reconcileOrderMove(context, {
    order: order({ status: current, paid }),
    from,
    to,
    actor: cashier,
    occurredAt: at(30),
    ...extra,
  });

describe('reconcileOrderMove', () => {
  it('ignores a move to where the order already is', () => {
    expect(settle('checked', 'busy', 'checked')).toEqual({ outcome: 'superseded' });
    expect(settle('done', 'checked', 'done')).toEqual({ outcome: 'superseded' });
  });

  it('does not let a late forward move undo later rework', () => {
    expect(settle('busy', 'busy', 'checked', { lastBackwardAt: at(31) })).toEqual({ outcome: 'superseded' });
    expect(settle('busy', 'busy', 'checked', { lastBackwardAt: at(30) })).toMatchObject({ outcome: 'applied' });
    expect(settle('busy', 'busy', 'checked', { lastBackwardAt: at(29) })).toMatchObject({ outcome: 'applied' });
  });

  it('applies a clean move from the current state, unflagged', () => {
    expect(settle('start', 'start', 'busy')).toEqual({
      outcome: 'applied',
      move: { to: 'busy', phase: 'open', overrides: [] },
      flagged: [],
    });
  });

  it('refuses a backward move from a state the order has left', () => {
    expect(settle('start', 'checked', 'busy', { reasonCode: 'mistake' })).toMatchObject({
      outcome: 'refused',
      blocks: [{ code: 'status_changed' }],
    });
    expect(settle('checked', 'busy', 'start', { reasonCode: 'mistake' })).toMatchObject({
      outcome: 'refused',
      blocks: [{ code: 'move_not_allowed' }],
    });
  });

  it('refuses every move on a voided order', () => {
    expect(settle('voided', 'start', 'busy')).toMatchObject({ outcome: 'refused', blocks: [{ code: 'order_closed' }] });
    expect(settle('voided', 'checked', 'done')).toMatchObject({
      outcome: 'refused',
      blocks: [{ code: 'order_closed' }],
    });
  });

  it('ignores an open state the order has already passed', () => {
    expect(settle('checked', 'start', 'busy')).toEqual({ outcome: 'superseded' });
    expect(settle('done', 'busy', 'checked')).toEqual({ outcome: 'superseded' });
  });

  it('applies a move the current state also has, though the till started elsewhere', () => {
    expect(settle('start', 'old', 'busy')).toMatchObject({ outcome: 'applied', move: { to: 'busy' }, flagged: [] });
    expect(settle('busy', 'start', 'voided', { actor: manager, reasonCode: 'mistake' })).toMatchObject({
      outcome: 'applied',
      move: { phase: 'voided' },
    });
  });

  it('refuses the rest', () => {
    expect(settle('start', 'checked', 'done')).toMatchObject({
      outcome: 'refused',
      blocks: [{ code: 'move_not_allowed' }],
    });
    expect(settle('done', 'busy', 'voided', { reasonCode: 'mistake' })).toMatchObject({
      outcome: 'refused',
      blocks: [{ code: 'order_closed' }],
    });
    expect(settle('start', 'start', 'mars')).toMatchObject({ outcome: 'refused', blocks: [{ code: 'state_unknown' }] });
    expect(settle('start', undefined, 'done')).toMatchObject({ outcome: 'refused' });
  });

  it('applies a move that broke a rule, keeps what the till sent, and flags it', () => {
    const nobody = { ...manager, permissions: new Set<string>() };
    const result = settle('checked', 'checked', 'done', {
      actor: cashier,
      approver: nobody,
      overrides: ['balance_due'],
    });
    expect(result).toMatchObject({
      outcome: 'applied',
      move: { to: 'done', phase: 'completed', overrides: ['balance_due'], approvedByUserId: MANAGER_ID },
      flagged: [{ code: 'balance_due' }],
    });
  });

  it('keeps an approval that holds, with no flag', () => {
    expect(settle('checked', 'checked', 'done', { approver: manager, overrides: ['balance_due'] })).toEqual({
      outcome: 'applied',
      move: { to: 'done', phase: 'completed', approvedByUserId: MANAGER_ID, overrides: ['balance_due'] },
      flagged: [],
    });
  });

  it('accepts a retired state and a module that is off without a flag', () => {
    expect(settle('start', 'start', 'old')).toMatchObject({ outcome: 'applied', flagged: [] });
    const off = sampleContext({ primary: null });
    const move = { order: order(), from: 'start', to: 'busy', actor: cashier, occurredAt: at(1) };
    expect(reconcileOrderMove(off, move)).toMatchObject({ outcome: 'applied', flagged: [] });
  });

  it('refuses an order whose flow this version does not have', () => {
    const move = { order: order({ module: 'other' }), from: 'start', to: 'busy', occurredAt: at(1) };
    expect(reconcileOrderMove(context, move)).toMatchObject({ outcome: 'refused', blocks: [{ code: 'flow_unknown' }] });
  });
});

describe('reconcileOrderCreate', () => {
  const request = { order: { branchId: BRANCH, module: 'sample', kind: 'sale' as const }, to: 'start', actor: cashier };

  it('applies a clean creation', () => {
    expect(reconcileOrderCreate(context, request)).toEqual({
      outcome: 'applied',
      move: { to: 'start', phase: 'open', overrides: [] },
      flagged: [],
    });
  });

  it('starts an order in the wrong state from the initial one, with every flag', () => {
    expect(reconcileOrderCreate(context, { ...request, to: 'busy', actor: undefined })).toMatchObject({
      outcome: 'applied',
      move: { to: 'start' },
      flagged: [{ code: 'initial_state_mismatch' }, { code: 'permission_missing' }],
    });
  });

  it('flags a missing permission, stays silent for a module that is off, refuses an unknown flow', () => {
    expect(reconcileOrderCreate(context, { ...request, actor: undefined })).toMatchObject({
      flagged: [{ code: 'permission_missing' }],
    });
    expect(reconcileOrderCreate(sampleContext({ primary: null }), request)).toMatchObject({
      outcome: 'applied',
      flagged: [],
    });
    expect(reconcileOrderCreate(context, { ...request, order: { ...request.order, module: 'other' } })).toMatchObject({
      outcome: 'refused',
      blocks: [{ code: 'flow_unknown' }],
    });
  });
});
