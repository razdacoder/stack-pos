// covers: spec 0007 AC-1 (flow rules fail the registry check), AC-3 (core permissions), AC-17 (permanent keys).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkModuleRegistry } from '../modules/definition.js';
import { corePermissionDefs, corePermissions } from '../modules/permissions.js';
import { direction } from './flow.js';
import { checkOrderFlow, returnFlow, type OrderFlow, type OrderMove, type OrderState } from './order-flow.js';
import { paymentFlow } from './payment-flow.js';
import { flowKeys, missingFlowKeys, type FlowKeys } from './permanence.js';
import { sampleFlow, sampleModule, WAIVE } from './workflow.spec-helpers.js';

const allowed = new Set<string>([...Object.values(corePermissions), WAIVE]);
const check = (flow: OrderFlow) => checkOrderFlow(flow, allowed);
const editState = (key: string, change: Partial<OrderState>): OrderFlow => ({
  ...sampleFlow,
  states: sampleFlow.states.map((s) => (s.key === key ? { ...s, ...change } : s)),
});
const editMove = (from: string, to: string, change: Partial<OrderMove>): OrderFlow => ({
  ...sampleFlow,
  moves: sampleFlow.moves.map((m) => (m.from === from && m.to === to ? { ...m, ...change } : m)),
});
const dropMoves = (drop: (m: OrderMove) => boolean): OrderFlow => ({
  ...sampleFlow,
  moves: sampleFlow.moves.filter((m) => !drop(m)),
});
const addMove = (move: OrderMove): OrderFlow => ({ ...sampleFlow, moves: [...sampleFlow.moves, move] });

describe('checkOrderFlow', () => {
  it('accepts the sample and return flows', () => {
    expect(check(sampleFlow)).toEqual([]);
    expect(checkOrderFlow(returnFlow, new Set(Object.values(corePermissions)))).toEqual([]);
  });

  const process = corePermissions.ordersProcess;
  it.each<[string, OrderFlow, RegExp]>([
    ['a bad state key', editState('busy', { key: 'Busy!' }), /state key "Busy!" is not valid/],
    ['a repeated state', { ...sampleFlow, states: [sampleFlow.states[0]!, ...sampleFlow.states] }, /declared twice/],
    ['an open state after the closed ones', editState('voided', { phase: 'open' }), /open ones first/],
    ['two completed states', editState('checked', { phase: 'completed' }), /exactly one completed/],
    ['an unknown initial state', { ...sampleFlow, initial: 'nowhere' }, /"nowhere" is not a state/],
    ['a retired initial state', editState('start', { retired: true }), /open and not retired/],
    ['a closed initial state', { ...sampleFlow, initial: 'done' }, /open and not retired/],
    ['a state nothing reaches', dropMoves((m) => m.to === 'old'), /"old" can't be reached/],
    ['a state that never completes', dropMoves((m) => m.from === 'old' && m.to === 'busy'), /"old" can't reach "done"/],
    [
      'a state that cannot be voided',
      dropMoves((m) => m.from === 'old' && m.to === 'voided'),
      /"old" has no move to the voided/,
    ],
    ['a repeated move', addMove(sampleFlow.moves[0]!), /start to old is declared twice/],
    [
      'a move to an unknown state',
      addMove({ from: 'start', to: 'mars', name: 'x', permission: process }),
      /unknown state "mars"/,
    ],
    [
      'a move out of a closed state',
      addMove({ from: 'done', to: 'voided', name: 'x', permission: process, reasons: [{ code: 'no', name: 'No' }] }),
      /leaves a closed state/,
    ],
    ['a move to itself', addMove({ from: 'busy', to: 'busy', name: 'x', permission: process }), /goes nowhere/],
    [
      'a backward move without reasons',
      {
        ...sampleFlow,
        moves: sampleFlow.moves.map(({ reasons, ...m }) =>
          m.to === 'start' ? m : { ...m, ...(reasons ? { reasons } : {}) },
        ),
      },
      /busy to start needs a list of reasons/,
    ],
    ['a void without reasons', editMove('busy', 'voided', { reasons: [] }), /busy to voided needs a list of reasons/],
    [
      'a repeated reason',
      editMove('busy', 'start', {
        reasons: [
          { code: 'aa', name: 'A' },
          { code: 'aa', name: 'B' },
        ],
      }),
      /"aa" is declared twice/,
    ],
    ['an empty list of reasons', editMove('start', 'busy', { reasons: [] }), /start to busy has an empty list/],
    [
      'a bad reason code',
      editMove('busy', 'start', { reasons: [{ code: 'Not Sure', name: 'Not sure' }] }),
      /reason code "Not Sure" is not valid/,
    ],
    [
      'an unknown permission',
      editMove('start', 'busy', { permission: 'other.thing' }),
      /unknown permission "other.thing"/,
    ],
    [
      'an unknown override permission',
      editMove('checked', 'done', { overrides: { balance_due: 'nope' } }),
      /unknown permission "nope"/,
    ],
    [
      'an automatic open move',
      editMove('start', 'busy', { automatic: 'fully_paid' }),
      /start to busy may not be automatic/,
    ],
    [
      'an override on an open move',
      editMove('start', 'busy', { overrides: {} }),
      /start to busy may not be automatic or waive/,
    ],
  ])('reports %s', (_name, flow, problem) => {
    expect(check(flow).join('\n')).toMatch(problem);
  });

  it('fails the module registry check, so a bad flow fails boot', () => {
    const bad = { ...sampleModule(), workflows: { order: editMove('start', 'busy', { permission: 'x' }) } };
    expect(checkModuleRegistry([bad])).toEqual([
      'module sample: order flow: move start to busy names unknown permission "x"',
    ]);
    expect(checkModuleRegistry([sampleModule()])).toEqual([]);
  });
});

describe('direction', () => {
  it('follows the order of the states', () => {
    expect(direction(sampleFlow, 'start', 'checked')).toBe('forward');
    expect(direction(sampleFlow, 'checked', 'busy')).toBe('backward');
    expect(direction(sampleFlow, 'busy', 'busy')).toBeUndefined();
    expect(direction(sampleFlow, 'busy', 'mars')).toBeUndefined();
  });
});

describe('core permissions', () => {
  it('lists every core key once with its default roles', () => {
    expect(corePermissionDefs.map((d) => d.key).toSorted()).toEqual(Object.values(corePermissions).toSorted());
    const roles = new Map(corePermissionDefs.map((d) => [d.key, d.defaultRoles]));
    expect(roles.get('orders.process')).toEqual(['owner', 'manager', 'cashier']);
    expect(roles.get('orders.void')).toEqual(['owner', 'manager']);
  });
});

describe('permanent keys of the core flows', () => {
  it.each([
    ['return', returnFlow],
    ['payment', paymentFlow],
  ])('the %s flow matches its committed list', (name, flow) => {
    const committed = JSON.parse(readFileSync(new URL(`${name}-flow.keys.json`, import.meta.url), 'utf8')) as FlowKeys;
    expect(missingFlowKeys(flow, committed)).toEqual([]);
    expect(flowKeys(flow)).toEqual(committed);
  });

  it('names a removed state and a removed move', () => {
    const flow = { ...sampleFlow, states: sampleFlow.states.slice(1), moves: sampleFlow.moves.slice(1) };
    expect(missingFlowKeys(flow, flowKeys(sampleFlow))).toEqual(['start', 'start>old']);
  });
});
