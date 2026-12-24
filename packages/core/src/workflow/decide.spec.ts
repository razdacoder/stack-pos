// covers: spec 0007 AC-2 to AC-7, AC-14, AC-17 (retired states), AC-19 and AC-20, plus the engine's purity.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { hookPoints, type OrderGuardPayload } from '../modules/hook-points.js';
import { guard } from '../modules/hooks.js';
import { orderAccess } from './access.js';
import { runWorkflowCase, workflowCaseSchema } from './corpus.js';
import { automaticMove, decideOrderCreate, decideOrderMove, type MoveRequest } from './decide.js';
import { returnFlow } from './order-flow.js';
import { decidePaymentMove } from './payment-flow.js';
import {
  BRANCH,
  cashier,
  manager,
  MANAGER_ID,
  order,
  sampleContext,
  sampleFlow,
  sampleModule,
  WAIVE,
} from './workflow.spec-helpers.js';

const context = sampleContext();
const decide = (request: MoveRequest) => decideOrderMove(context, request);
const codes = (request: MoveRequest, ctx = context) => {
  const decision = decideOrderMove(ctx, request);
  return decision.ok ? [] : decision.blocks.map((b) => b.code);
};

describe('illegal moves', () => {
  it.each<[string, MoveRequest, string]>([
    ['an unknown module', { order: order({ module: 'other' }), to: 'busy' }, 'flow_unknown'],
    ['an unknown current state', { order: order({ status: 'mars' }), to: 'busy' }, 'state_unknown'],
    ['an unknown target', { order: order(), to: 'mars' }, 'state_unknown'],
    ['a completed order', { order: order({ status: 'done' }), to: 'voided' }, 'order_closed'],
    ['a voided order', { order: order({ status: 'voided' }), to: 'start' }, 'order_closed'],
    ['an undeclared move', { order: order(), to: 'done' }, 'move_not_allowed'],
  ])('%s gives one block and stops', (_name, request, code) => {
    const decision = decide(request);
    expect(decision).toMatchObject({ ok: false, kind: 'illegal', blocks: [{ code }] });
    expect(decision.ok || decision.blocks).toHaveLength(1);
  });
});

describe('every pair of states (AC-2, AC-5)', () => {
  const declared = new Set(sampleFlow.moves.map((m) => `${m.from}>${m.to}`));
  const keys = sampleFlow.states.map((s) => s.key);
  it.each(keys.flatMap((from) => keys.map((to) => [from, to] as const)))(
    '%s to %s is legal only when declared',
    (from, to) => {
      const decision = decide({ order: order({ status: from }), to });
      // Nobody is named, so a declared move is always blocked, never allowed and never illegal.
      expect(decision).toMatchObject({ ok: false, kind: declared.has(`${from}>${to}`) ? 'blocked' : 'illegal' });
    },
  );

  it('gives every block a code and a message a person can read', () => {
    const everything = decide({
      order: order({ status: 'busy', paid: 5, activeLineCount: 0 }),
      to: 'done',
      reasonCode: 'bored',
    });
    expect(everything).toMatchObject({
      kind: 'blocked',
      blocks: [
        { code: 'permission_missing', permission: 'orders.process' },
        { code: 'reason_unknown' },
        { code: 'order_empty' },
        { code: 'balance_due' },
        { code: 'needs_customer', module: 'sample', guard: 'customer' },
      ],
    });
    for (const block of everything.ok ? [] : everything.blocks) expect(block.message).toMatch(/^.+\.$/);
  });

  it('gives the same answer twice and leaves the request as it was', () => {
    const request = { order: order(), to: 'voided', actor: manager, reasonCode: 'mistake', overrides: ['balance_due'] };
    const before = structuredClone(request);
    expect(decide(request)).toEqual(decide(request));
    expect(request).toEqual(before);
  });
});

describe('permissions', () => {
  it('lets the actor move, and does not record an approver who was not needed', () => {
    expect(decide({ order: order(), to: 'busy', actor: cashier, approver: manager })).toEqual({
      ok: true,
      move: { from: 'start', to: 'busy', phase: 'open', overrides: [] },
    });
  });

  it('records the approver whose permission was used', () => {
    const request = { order: order(), to: 'voided', actor: cashier, reasonCode: 'mistake' };
    expect(decide(request)).toMatchObject({ blocks: [{ code: 'permission_missing', permission: 'orders.void' }] });
    expect(decide({ ...request, approver: manager })).toMatchObject({
      ok: true,
      move: { approvedByUserId: MANAGER_ID },
    });
  });

  it('blocks a move nobody is named for', () => {
    expect(codes({ order: order(), to: 'busy' })).toEqual(['permission_missing']);
  });
});

describe('completion', () => {
  const at = (extra: Parameters<typeof order>[0]) => order({ status: 'checked', ...extra });

  it('names the permission that waives a balance', () => {
    expect(decide({ order: at({ paid: 999 }), to: 'done', actor: cashier })).toEqual({
      ok: false,
      kind: 'blocked',
      blocks: [{ code: 'balance_due', message: expect.any(String), permission: WAIVE }],
    });
  });

  it('waives a balance only when asked, by someone who may, and records it', () => {
    const request = { order: at({}), to: 'done', actor: cashier, overrides: ['balance_due'] };
    expect(codes(request)).toEqual(['balance_due']);
    expect(codes({ ...request, actor: manager, overrides: [] })).toEqual(['balance_due']);
    expect(decide({ ...request, actor: manager })).toMatchObject({ ok: true, move: { overrides: ['balance_due'] } });
    const approved = decide({ ...request, approver: manager });
    expect(approved).toMatchObject({ ok: true, move: { overrides: ['balance_due'], approvedByUserId: MANAGER_ID } });
  });

  it('lets one approver cover both the move and the balance', () => {
    const nobody = { ...cashier, permissions: new Set<string>() };
    const request = { order: at({}), to: 'done', actor: nobody, approver: manager, overrides: ['balance_due'] };
    expect(decide(request)).toMatchObject({
      ok: true,
      move: { overrides: ['balance_due'], approvedByUserId: MANAGER_ID },
    });
  });

  it('records no waiver when the order turned out to be paid', () => {
    const request = { order: at({ paid: 1000 }), to: 'done', actor: cashier, approver: manager };
    expect(decide({ ...request, overrides: ['balance_due'] })).toEqual({
      ok: true,
      move: { from: 'checked', to: 'done', phase: 'completed', overrides: [] },
    });
  });

  it('cannot be waived on a move that declares no override', () => {
    const request = { order: order({ status: 'busy', paid: 999 }), to: 'done', actor: manager };
    const decision = decide({ ...request, overrides: ['balance_due'] });
    expect(decision).toMatchObject({ blocks: [{ code: 'balance_due' }, { code: 'needs_customer' }] });
    expect(decision.ok || decision.blocks[0]).not.toHaveProperty('permission');
  });

  it('never waives money owed to the customer', () => {
    expect(
      codes({ order: at({ paid: 1001 }), to: 'done', actor: manager, overrides: ['balance_due', 'refund_due'] }),
    ).toEqual(['refund_due']);
  });

  it('refuses an empty order and accepts a free one', () => {
    expect(codes({ order: at({ total: 0, activeLineCount: 0 }), to: 'done', actor: cashier })).toEqual(['order_empty']);
    expect(codes({ order: at({ total: 0 }), to: 'done', actor: cashier })).toEqual([]);
  });
});

describe('voids and reasons', () => {
  const voiding = { to: 'voided', actor: manager, reasonCode: 'mistake' };

  it('waits until no money is held or pending', () => {
    expect(codes({ order: order({ paid: 500 }), ...voiding })).toEqual(['payments_outstanding']);
    expect(codes({ order: order({ paid: -500 }), ...voiding })).toEqual(['payments_outstanding']);
    expect(codes({ order: order({ hasPendingPayment: true }), ...voiding })).toEqual(['payment_pending']);
  });

  it('needs a listed reason, and a note for other', () => {
    const base = { order: order(), to: 'voided', actor: manager };
    expect(codes(base)).toEqual(['reason_required']);
    expect(codes({ ...base, reasonCode: 'bored' })).toEqual(['reason_unknown']);
    expect(codes({ ...base, reasonCode: 'other' })).toEqual(['reason_note_required']);
    expect(codes({ ...base, reasonCode: 'other', reason: '   ' })).toEqual(['reason_note_required']);
    expect(codes({ ...base, reasonCode: 'other', reason: 'Till fell over' })).toEqual([]);
  });

  it('refuses a reason on a move that has none, so history only holds listed codes', () => {
    expect(codes({ order: order(), to: 'busy', actor: cashier, reasonCode: 'mistake' })).toEqual(['reason_unknown']);
  });
});

describe('settings, retired states and modules that are off', () => {
  const skip = (value: string) =>
    sampleContext({ rows: [{ module: 'sample', branchId: null, enabled: true, settings: { skip: value } }] });

  it('follows the setting, and a rule that throws keeps the move off', () => {
    const request = { order: order(), to: 'checked', actor: cashier };
    expect(codes(request)).toEqual(['move_disabled']);
    expect(codes(request, skip('yes'))).toEqual([]);
    expect(codes(request, skip('crash'))).toEqual(['move_disabled']);
  });

  it('refuses to enter a retired state but lets orders leave it', () => {
    expect(codes({ order: order(), to: 'old', actor: cashier })).toEqual(['state_retired']);
    expect(codes({ order: order({ status: 'old' }), to: 'busy', actor: cashier })).toEqual([]);
  });

  it('still finds the flow of a module that is off, and says it is off', () => {
    expect(codes({ order: order(), to: 'busy', actor: cashier }, sampleContext({ primary: null }))).toEqual([
      'module_disabled',
    ]);
  });
});

describe('guards (AC-14)', () => {
  it('get the order view, and a blocking and a throwing guard both appear beside the core blocks', () => {
    const seen = vi.fn<(payload: OrderGuardPayload) => void>();
    const module = sampleModule([
      guard(hookPoints.orderBeforeComplete, 'says_no', (payload) => {
        seen(payload);
        return { ok: false, reason: 'not_today', message: 'No.' };
      }),
      guard(hookPoints.orderBeforeComplete, 'breaks', () => {
        throw new Error('bug');
      }),
      guard(hookPoints.orderBeforeVoid, 'other_point', () => ({ ok: false, reason: 'wrong', message: '' })),
    ]);
    const view = order({ status: 'checked' });
    const decision = decideOrderMove(sampleContext({ module }), { order: view, to: 'done', actor: cashier });
    expect(decision).toMatchObject({
      ok: false,
      kind: 'blocked',
      blocks: [
        { code: 'balance_due' },
        { code: 'not_today', message: 'No.', module: 'sample', guard: 'says_no' },
        { code: 'hook_failed', module: 'sample', guard: 'breaks' },
      ],
    });
    expect(seen).toHaveBeenCalledWith(view);
  });

  it('do not run for a move between open states', () => {
    const module = sampleModule([
      guard(hookPoints.orderBeforeComplete, 'no', () => ({ ok: false, reason: 'no', message: '' }), 'all'),
    ]);
    expect(codes({ order: order(), to: 'busy', actor: cashier }, sampleContext({ module }))).toEqual([]);
  });
});

describe('automaticMove (AC-6)', () => {
  it('completes a paid order with nobody named', () => {
    expect(automaticMove(context, order({ status: 'busy', paid: 1000 }))).toMatchObject({
      ok: true,
      move: { to: 'done' },
    });
  });

  it('is not due while a balance remains, when no money was taken, or where the flow has none', () => {
    expect(automaticMove(context, order({ status: 'busy', paid: 999 }))).toBeUndefined();
    expect(automaticMove(context, order({ status: 'busy', paid: 1001 }))).toBeUndefined();
    expect(automaticMove(context, order({ status: 'busy', total: 0 }))).toBeUndefined();
    expect(automaticMove(context, order({ module: 'other', paid: 1000 }))).toBeUndefined();
    expect(automaticMove(context, order({ status: 'checked', paid: 1000 }))).toBeUndefined();
    expect(automaticMove(context, order({ status: 'done', paid: 1000 }))).toBeUndefined();
  });

  it('returns the blocks when a rule stops it', () => {
    const decision = automaticMove(context, order({ status: 'busy', paid: 1000, activeLineCount: 0 }));
    expect(decision).toMatchObject({ ok: false, kind: 'blocked', blocks: [{ code: 'order_empty' }] });
  });

  it('gives no free pass to a move that is not automatic', () => {
    expect(codes({ order: order({ status: 'checked', paid: 1000 }), to: 'done', automatic: true })).toEqual([
      'permission_missing',
    ]);
  });
});

describe('a request that only claims to be automatic (AC-3, AC-6)', () => {
  it('still needs someone with the permission when no money was taken', () => {
    const free = order({ status: 'busy', total: 0 });
    expect(codes({ order: free, to: 'done', automatic: true })).toEqual(['permission_missing']);
    expect(codes({ order: free, to: 'done', automatic: true, actor: cashier })).toEqual([]);
  });

  it('still needs the order to be paid', () => {
    expect(codes({ order: order({ status: 'busy', paid: 400 }), to: 'done', automatic: true })).toContain(
      'balance_due',
    );
  });
});

describe('decideOrderCreate', () => {
  const base = { order: { branchId: BRANCH, module: 'sample', kind: 'sale' as const }, to: 'start' };

  it('accepts the initial state from someone who may process orders', () => {
    expect(decideOrderCreate(context, { ...base, actor: cashier })).toEqual({
      ok: true,
      move: { to: 'start', phase: 'open', overrides: [] },
    });
    const noRights = { ...cashier, permissions: new Set<string>() };
    expect(decideOrderCreate(context, { ...base, actor: noRights, approver: manager })).toMatchObject({
      move: { approvedByUserId: MANAGER_ID },
    });
    expect(decideOrderCreate(context, base)).toMatchObject({
      kind: 'blocked',
      blocks: [{ code: 'permission_missing' }],
    });
  });

  it('refuses an unknown flow or another state as illegal', () => {
    expect(decideOrderCreate(context, { ...base, to: 'busy', actor: cashier })).toMatchObject({
      kind: 'illegal',
      blocks: [{ code: 'initial_state_mismatch' }],
    });
    expect(
      decideOrderCreate(context, { ...base, order: { ...base.order, module: 'other' }, actor: cashier }),
    ).toMatchObject({ kind: 'illegal', blocks: [{ code: 'flow_unknown' }] });
  });

  it('uses the core flow for a return', () => {
    expect(
      decideOrderCreate(context, { order: { ...base.order, kind: 'return' }, to: returnFlow.initial, actor: cashier })
        .ok,
    ).toBe(true);
  });
});

describe('orderAccess (AC-20)', () => {
  it.each([
    ['busy', 0, true, true],
    ['done', 400, false, true],
    ['done', 1000, false, false],
    ['done', 1200, false, false],
    ['voided', 0, false, false],
    ['mars', 0, false, false],
  ])('%s with %i paid', (status, paid, canEdit, canPay) => {
    expect(orderAccess(sampleFlow, order({ status, paid }))).toEqual({ canEdit, canPay });
  });
});

describe('decidePaymentMove (AC-19)', () => {
  const states = ['pending', 'succeeded', 'failed', 'voided'];
  const legal = new Set(['pending>succeeded', 'pending>failed', 'succeeded>voided']);
  it.each(states.flatMap((from) => states.map((to) => [from, to] as const)))('%s to %s', (from, to) => {
    expect(decidePaymentMove(from, to).ok).toBe(legal.has(`${from}>${to}`));
  });
  it('names an unknown status', () => {
    expect(decidePaymentMove('pending', 'lost')).toMatchObject({ ok: false, blocks: [{ code: 'state_unknown' }] });
  });
});

describe('core corpus', () => {
  const dir = join(import.meta.dirname, '../../fixtures/workflow');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  it.each(files)('%s', (file) => {
    const testCase = workflowCaseSchema.parse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    expect(runWorkflowCase([sampleModule()], testCase)).toEqual(testCase.expected);
  });
});

describe('engine purity (AC-2)', () => {
  const sources = readdirSync(import.meta.dirname).filter((f) => f.endsWith('.ts') && !f.includes('.spec'));
  it.each(sources)('%s reads no clock and no randomness', (file) => {
    const text = readFileSync(join(import.meta.dirname, file), 'utf8');
    for (const banned of ['Date.', 'new Date', 'Math.random', 'newId', 'nowTimestamp', 'node:']) {
      expect(text.includes(banned), `${file} uses ${banned}`).toBe(false);
    }
  });
});
