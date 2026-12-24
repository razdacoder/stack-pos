import type { Flow } from './flow.js';

/** The permanent keys of a flow, as committed next to it: state keys, and moves written `from>to`. */
export interface FlowKeys {
  readonly states: readonly string[];
  readonly moves: readonly string[];
}

/** The keys a flow declares today. */
export function flowKeys(flow: Flow): FlowKeys {
  return { states: flow.states.map((s) => s.key), moves: flow.moves.map((m) => `${m.from}>${m.to}`) };
}

/**
 * Committed keys the flow no longer has. Must stay empty: stored orders and older tills still use them. Retire a
 * state instead of removing it (spec 0007, AC-17).
 */
export function missingFlowKeys(flow: Flow, committed: FlowKeys): string[] {
  const now = flowKeys(flow);
  return [
    ...committed.states.filter((key) => !now.states.includes(key)),
    ...committed.moves.filter((key) => !now.moves.includes(key)),
  ];
}
