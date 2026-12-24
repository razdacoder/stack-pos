import { WORKFLOW_KEY } from '../values/codes.js';
import { moveBlock, type MoveBlock } from './blocks.js';

/** One state of a flow. Its key is permanent: a state no longer used is marked `retired`, never deleted. */
export interface FlowState {
  readonly key: string;
  /** Shown to people. */
  readonly name: string;
  /** No live move may enter it; it can still be left. */
  readonly retired?: boolean;
}

/** A reason a person picks when they make a move. The code `other` needs a note. */
export interface MoveReason {
  readonly code: string;
  readonly name: string;
}

/** One allowed move. `(from, to)` identifies it. */
export interface FlowMove {
  readonly from: string;
  readonly to: string;
  /** The button label. */
  readonly name: string;
  readonly permission?: string;
  /** When present, the move needs one of these codes. */
  readonly reasons?: readonly MoveReason[];
  /** Is the move switched on under the module's effective settings? Absent means always. */
  enabledWhen?(settings: Readonly<Record<string, unknown>>): boolean;
}

/** States in order (which defines forward and backward) and the moves between them. */
export interface Flow<S extends FlowState = FlowState, M extends FlowMove = FlowMove> {
  readonly initial: string;
  readonly states: readonly S[];
  readonly moves: readonly M[];
}

/** Declares a flow and freezes it. `checkFlow` reports broken rules. */
export function defineFlow<F extends Flow>(flow: F): F {
  for (const entry of [...flow.states, ...flow.moves]) Object.freeze(entry);
  Object.freeze(flow.states);
  Object.freeze(flow.moves);
  return Object.freeze(flow);
}

/** The state with this key, or undefined. */
export function findState<S extends FlowState>(flow: Flow<S>, key: string): S | undefined {
  return flow.states.find((state) => state.key === key);
}

/** The declared move between two states, or undefined. */
export function findMove<M extends FlowMove>(flow: Flow<FlowState, M>, from: string, to: string): M | undefined {
  return flow.moves.find((move) => move.from === from && move.to === to);
}

/** Which way `from` to `to` goes in the list of states; undefined when either is unknown or they are the same. */
export function direction(flow: Flow, from: string, to: string): 'forward' | 'backward' | undefined {
  const a = flow.states.findIndex((state) => state.key === from);
  const b = flow.states.findIndex((state) => state.key === to);
  if (a === -1 || b === -1 || a === b) return undefined;
  return b > a ? 'forward' : 'backward';
}

/** The block for a state key the flow does not have. */
export function unknownState(key: string): MoveBlock {
  return moveBlock('state_unknown', `This flow has no state "${key}".`);
}

/** The block for a pair of states with no declared move between them. */
export function moveNotAllowed(from: FlowState, to: FlowState): MoveBlock {
  return moveBlock('move_not_allowed', `Moving from ${from.name} to ${to.name} is not allowed.`);
}

/**
 * Problems any flow can have: bad or repeated state keys, an unknown initial state, moves that repeat, go nowhere
 * or name unknown states, and bad or repeated reason codes.
 */
export function checkFlow(flow: Flow): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  for (const state of flow.states) {
    if (!WORKFLOW_KEY.test(state.key)) problems.push(`state key "${state.key}" is not valid`);
    if (keys.has(state.key)) problems.push(`state "${state.key}" is declared twice`);
    keys.add(state.key);
  }
  if (!keys.has(flow.initial)) problems.push(`initial state "${flow.initial}" is not a state`);
  const pairs = new Set<string>();
  for (const move of flow.moves) {
    const id = `${move.from} to ${move.to}`;
    if (pairs.has(id)) problems.push(`move ${id} is declared twice`);
    pairs.add(id);
    if (move.from === move.to) problems.push(`move ${id} goes nowhere`);
    for (const key of [move.from, move.to]) {
      if (!keys.has(key)) problems.push(`move ${id} names unknown state "${key}"`);
    }
    if (move.reasons?.length === 0) problems.push(`move ${id} has an empty list of reasons`);
    const codes = new Set<string>();
    for (const reason of move.reasons ?? []) {
      if (!WORKFLOW_KEY.test(reason.code)) problems.push(`move ${id}: reason code "${reason.code}" is not valid`);
      if (codes.has(reason.code)) problems.push(`move ${id}: reason "${reason.code}" is declared twice`);
      codes.add(reason.code);
    }
  }
  return problems;
}
