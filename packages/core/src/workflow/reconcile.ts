import type { UserId } from '../values/ids.js';
import type { Timestamp } from '../values/timestamp.js';
import { moveBlock, type MoveBlock } from './blocks.js';
import type { WorkflowContext } from './context.js';
import { judgeCreate, judgeMove, type CreateRequest, type JudgedMove, type MoveRequest } from './decide.js';
import { direction, findMove, findState } from './flow.js';
import type { OrderPhase } from './order-flow.js';

/** A move a till already made, judged against the server's order. */
export interface SyncedMove extends MoveRequest {
  /** The state the till moved it from. */
  readonly from?: string | undefined;
  readonly occurredAt: Timestamp;
  /** When the order last went backward on the server, if it ever did. */
  readonly lastBackwardAt?: Timestamp | undefined;
}

/** What to store for a synced move that counts. */
export interface ReconciledMove {
  readonly to: string;
  readonly phase: OrderPhase;
  readonly approvedByUserId?: UserId;
  readonly overrides: readonly string[];
}

/** `superseded` writes nothing. `applied` may carry blocks to flag for a manager. */
export type Reconciliation = { readonly outcome: 'superseded' } | Settlement;

/** A move that was judged: stored, or refused. */
export type Settlement =
  | { readonly outcome: 'applied'; readonly move: ReconciledMove; readonly flagged: MoveBlock[] }
  | { readonly outcome: 'refused'; readonly blocks: MoveBlock[] };

/** Not worth a flag: an older till behaving correctly, and a conflict sync already writes (spec 0004). */
const SILENT = new Set<string>(['state_retired', 'module_disabled']);

/** Applies a judged move, flagging the rules it broke. `extra` blocks are flagged too. */
function settle(
  judged: JudgedMove,
  sent: Pick<MoveRequest, 'approver' | 'overrides'>,
  extra: readonly MoveBlock[] = [],
): Settlement {
  if (!judged.legal) return { outcome: 'refused', blocks: [judged.block] };
  const flagged = [...extra, ...judged.blocks.filter((block) => !SILENT.has(block.code))];
  const { to, phase, approvedByUserId, overrides } = judged.move;
  // A flagged move keeps what the till sent, so a manager sees what really happened.
  const approver = flagged.length > 0 ? sent.approver?.userId : approvedByUserId;
  return {
    outcome: 'applied',
    move: {
      to,
      phase,
      ...(approver === undefined ? {} : { approvedByUserId: approver }),
      overrides: flagged.length > 0 ? [...(sent.overrides ?? [])] : overrides,
    },
    flagged,
  };
}

function refuse(context: WorkflowContext, move: SyncedMove): Settlement {
  const judged = judgeMove(context, move);
  const block = judged.legal
    ? moveBlock('status_changed', `This order is now "${move.order.status}" on the server.`)
    : judged.block;
  return { outcome: 'refused', blocks: [block] };
}

/**
 * Settles a move a till made while the server's order may have moved on (spec 0007, *Sync rules*; the caller has
 * already dropped repeats). The first case that matches wins. A legal move that breaks a rule is applied and
 * flagged, because it really happened; only a move the flow does not have is refused.
 */
export function reconcileOrderMove(context: WorkflowContext, move: SyncedMove): Reconciliation {
  const { from, to, occurredAt, lastBackwardAt } = move;
  const current = move.order.status;
  if (to === current) return { outcome: 'superseded' };
  const flow = context.flowFor(move.order);
  if (!flow) return refuse(context, move);
  const toOpen = findState(flow, to)?.phase === 'open';
  const way = from === undefined ? undefined : direction(flow, from, to);
  // Timestamps are fixed width UTC, so text order is time order.
  if (way === 'forward' && toOpen && lastBackwardAt !== undefined && occurredAt < lastBackwardAt) {
    return { outcome: 'superseded' };
  }
  if (from === current) return settle(judgeMove(context, move), move);
  if (way === 'backward') return refuse(context, move);
  const phase = findState(flow, current)?.phase;
  if (phase === 'voided') return refuse(context, move);
  if (toOpen && (phase === 'completed' || direction(flow, current, to) === 'backward')) {
    return { outcome: 'superseded' };
  }
  if (direction(flow, current, to) === 'forward' && findMove(flow, current, to))
    return settle(judgeMove(context, move), move);
  return refuse(context, move);
}

/**
 * Settles an order a till already created. One in the wrong first state is stored in the flow's initial state and
 * flagged; one whose flow this version does not have is refused (spec 0007, *Sync rules*).
 */
export function reconcileOrderCreate(context: WorkflowContext, request: CreateRequest): Settlement {
  const flow = context.flowFor(request.order);
  const judged = judgeCreate(context, request);
  if (flow && !judged.legal) {
    return settle(judgeCreate(context, { ...request, to: flow.initial }), request, [judged.block]);
  }
  return settle(judged, request);
}
