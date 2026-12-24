import { corePermissions } from '../modules/permissions.js';
import { checkFlow, defineFlow, direction, type Flow, type FlowMove, type FlowState, type MoveReason } from './flow.js';

/** What a state means for the order: still being worked on, sold, or cancelled. */
export type OrderPhase = 'open' | 'completed' | 'voided';

/** A state an order can be in. */
export interface OrderState extends FlowState {
  readonly phase: OrderPhase;
}

/** A move an order can make. Always names the permission it needs. */
export interface OrderMove extends FlowMove {
  readonly permission: string;
  /** Taken by itself when a payment brings the balance to zero. */
  readonly automatic?: 'fully_paid';
  /** Rules this move may waive, each with the permission that waives it. */
  readonly overrides?: { readonly balance_due?: string };
}

/** The life of an order: open states first, then the completed state, then the voided state. */
export type OrderFlow = Flow<OrderState, OrderMove>;

/** Declares an order flow. `checkOrderFlow` reports broken rules at boot. */
export function defineOrderFlow(flow: OrderFlow): OrderFlow {
  return defineFlow(flow);
}

/** The reasons every void offers. */
export const voidReasons: readonly MoveReason[] = Object.freeze([
  { code: 'customer_cancelled', name: 'Customer cancelled' },
  { code: 'mistake', name: 'Entered by mistake' },
  { code: 'duplicate', name: 'Duplicate order' },
  { code: 'other', name: 'Other' },
]);

/** The flow of every `return` order, whichever module sold the goods. */
export const returnFlow: OrderFlow = defineOrderFlow({
  initial: 'open',
  states: [
    { key: 'open', name: 'Open', phase: 'open' },
    { key: 'completed', name: 'Completed', phase: 'completed' },
    { key: 'voided', name: 'Voided', phase: 'voided' },
  ],
  moves: [
    {
      from: 'open',
      to: 'completed',
      name: 'Complete return',
      permission: corePermissions.ordersProcess,
      automatic: 'fully_paid',
    },
    { from: 'open', to: 'voided', name: 'Void return', permission: corePermissions.ordersVoid, reasons: voidReasons },
  ],
});

/** Every state reachable from `start` over the declared moves, `start` included. */
function reachable(flow: OrderFlow, start: string): Set<string> {
  const seen = new Set([start]);
  const queue = [start];
  for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
    for (const move of flow.moves) {
      if (move.from === key && !seen.has(move.to)) {
        seen.add(move.to);
        queue.push(move.to);
      }
    }
  }
  return seen;
}

/**
 * Checks the flow rules of spec 0007 and returns the problems found. `permissions` holds every key a move may name:
 * core's, plus the ones the same module declares.
 */
export function checkOrderFlow(flow: OrderFlow, permissions: ReadonlySet<string>): string[] {
  const problems = checkFlow(flow);
  const phases = flow.states.map((state) => state.phase);
  const open = flow.states.filter((state) => state.phase === 'open');
  const expected = [...open.map(() => 'open'), 'completed', 'voided'];
  if (open.length === 0 || phases.join() !== expected.join()) {
    problems.push('states must be the open ones first, then exactly one completed, then exactly one voided');
  }
  const phaseOf = new Map(flow.states.map((state) => [state.key, state.phase]));
  const completed = flow.states.find((state) => state.phase === 'completed')?.key;

  const initial = flow.states.find((state) => state.key === flow.initial);
  if (initial && (initial.phase !== 'open' || initial.retired)) {
    problems.push(`initial state "${flow.initial}" must be open and not retired`);
  }
  const fromInitial = reachable(flow, flow.initial);
  for (const { key } of open) {
    if (!fromInitial.has(key)) problems.push(`state "${key}" can't be reached from "${flow.initial}"`);
    if (completed !== undefined && !reachable(flow, key).has(completed)) {
      problems.push(`state "${key}" can't reach "${completed}"`);
    }
    if (!flow.moves.some((move) => move.from === key && phaseOf.get(move.to) === 'voided')) {
      problems.push(`state "${key}" has no move to the voided state`);
    }
  }

  for (const move of flow.moves) {
    const id = `${move.from} to ${move.to}`;
    const from = phaseOf.get(move.from);
    const to = phaseOf.get(move.to);
    if (from !== undefined && from !== 'open') problems.push(`move ${id} leaves a closed state`);
    if ((to === 'voided' || direction(flow, move.from, move.to) === 'backward') && !move.reasons?.length) {
      problems.push(`move ${id} needs a list of reasons`);
    }
    for (const permission of [move.permission, move.overrides?.balance_due]) {
      if (permission !== undefined && !permissions.has(permission)) {
        problems.push(`move ${id} names unknown permission "${permission}"`);
      }
    }
    if (to !== 'completed' && (move.automatic !== undefined || move.overrides !== undefined)) {
      problems.push(`move ${id} may not be automatic or waive a rule, only a move to the completed state may`);
    }
  }
  return problems;
}
