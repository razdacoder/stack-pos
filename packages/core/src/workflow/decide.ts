import { hookPoints } from '../modules/hook-points.js';
import { corePermissions } from '../modules/permissions.js';
import type { BranchId, CustomerId, OrderId, UserId } from '../values/ids.js';
import type { Money } from '../values/money.js';
import { moveBlock, type MoveBlock } from './blocks.js';
import type { WorkflowContext } from './context.js';
import { findMove, findState, moveNotAllowed, unknownState } from './flow.js';
import type { OrderMove, OrderPhase, OrderState } from './order-flow.js';

/** The order as the engine judges it. */
export interface OrderView {
  readonly orderId: OrderId;
  readonly branchId: BranchId;
  readonly module: string;
  readonly kind: 'sale' | 'return';
  readonly status: string;
  readonly total: Money;
  /** Sum of the succeeded payments. */
  readonly paidTotal: Money;
  readonly hasPendingPayment: boolean;
  /** Lines that are not voided. */
  readonly activeLineCount: number;
  readonly customerId?: CustomerId;
}

/** A person and what they may do. The caller has already verified who they are. */
export interface Actor {
  readonly userId: UserId;
  readonly permissions: ReadonlySet<string>;
}

/** A move someone (or a payment) asks for. */
export interface MoveRequest {
  readonly order: OrderView;
  readonly to: string;
  readonly actor?: Actor | undefined;
  /** A second person who approves what the actor may not do alone. */
  readonly approver?: Actor | undefined;
  readonly reasonCode?: string | undefined;
  /** A free text note. */
  readonly reason?: string | undefined;
  /** Rules the actor asks to waive, e.g. `balance_due`. */
  readonly overrides?: readonly string[] | undefined;
  /** The order asks for this itself because it is now paid. */
  readonly automatic?: boolean | undefined;
}

/** The creation of an order. */
export interface CreateRequest {
  readonly order: Pick<OrderView, 'branchId' | 'module' | 'kind'>;
  readonly to: string;
  readonly actor?: Actor | undefined;
  readonly approver?: Actor | undefined;
}

/** An allowed move, with what to record. */
export interface DecidedMove {
  /** Absent on creation. */
  readonly from?: string;
  readonly to: string;
  readonly phase: OrderPhase;
  /** Set only when the approver's permission was needed. */
  readonly approvedByUserId?: UserId;
  /** Rules that were really waived. */
  readonly overrides: string[];
}

/** `illegal`: the flow has no such move. `blocked`: a rule stops it, and every block found is listed. */
export type MoveDecision =
  | { readonly ok: true; readonly move: DecidedMove }
  | { readonly ok: false; readonly kind: 'illegal' | 'blocked'; readonly blocks: MoveBlock[] };

/** A declared move after every rule ran: the move as it would be recorded, and what stands in its way. */
export type JudgedMove =
  | { readonly legal: false; readonly block: MoveBlock }
  | { readonly legal: true; readonly move: DecidedMove; readonly blocks: MoveBlock[] };

const FLOW_UNKNOWN = moveBlock('flow_unknown', 'This version has no order flow for this kind of order.');
const MODULE_DISABLED = moveBlock('module_disabled', 'This module is switched off for this branch.');

/** Who meets a permission, if anyone. */
function holderOf(
  permission: string,
  people: Pick<MoveRequest, 'actor' | 'approver'>,
): 'actor' | 'approver' | undefined {
  if (people.actor?.permissions.has(permission)) return 'actor';
  return people.approver?.permissions.has(permission) ? 'approver' : undefined;
}

function permissionMissing(permission: string): MoveBlock {
  return moveBlock('permission_missing', `This needs someone with the permission ${permission}.`, permission);
}

function isEnabled(move: OrderMove, settings: Readonly<Record<string, unknown>>): boolean {
  if (!move.enabledWhen) return true;
  try {
    return move.enabledWhen(settings);
  } catch {
    // Fail closed, like a guard that throws.
    return false;
  }
}

function reasonBlock(move: OrderMove, request: MoveRequest): MoveBlock | undefined {
  const { reasonCode } = request;
  if (reasonCode === undefined) {
    return move.reasons ? moveBlock('reason_required', 'Pick a reason first.') : undefined;
  }
  if (!move.reasons?.some((reason) => reason.code === reasonCode)) {
    return moveBlock('reason_unknown', `"${reasonCode}" is not a reason for this move.`);
  }
  if (reasonCode === 'other' && !request.reason?.trim()) {
    return moveBlock('reason_note_required', 'Write a short note to explain the reason.');
  }
  return undefined;
}

/** Runs every rule on a move. Shared by the live verdict and the sync rules; prefer `decideOrderMove`. */
export function judgeMove(context: WorkflowContext, request: MoveRequest): JudgedMove {
  const { order } = request;
  const illegal = (block: MoveBlock): JudgedMove => ({ legal: false, block });
  const flow = context.flowFor(order);
  if (!flow) return illegal(FLOW_UNKNOWN);
  const current: OrderState | undefined = findState(flow, order.status);
  const target: OrderState | undefined = findState(flow, request.to);
  if (!current) return illegal(unknownState(order.status));
  if (!target) return illegal(unknownState(request.to));
  if (current.phase !== 'open') return illegal(moveBlock('order_closed', `This order is already ${current.name}.`));
  const move = findMove(flow, current.key, target.key);
  if (!move) return illegal(moveNotAllowed(current, target));

  const blocks: MoveBlock[] = [];
  const overrides: string[] = [];
  let approverUsed = false;
  if (!context.isEnabled(order.module)) blocks.push(MODULE_DISABLED);
  if (target.retired) blocks.push(moveBlock('state_retired', `${target.name} is no longer used.`));
  if (!isEnabled(move, context.settingsFor(order.module))) {
    blocks.push(moveBlock('move_disabled', `${move.name} is switched off in this module's settings.`));
  }
  const automatic = request.automatic === true && move.automatic === 'fully_paid' && order.paidTotal !== 0;
  if (!automatic) {
    const holder = holderOf(move.permission, request);
    if (holder === undefined) blocks.push(permissionMissing(move.permission));
    approverUsed = holder === 'approver';
  }
  const reason = reasonBlock(move, request);
  if (reason) blocks.push(reason);

  if (target.phase === 'completed') {
    if (order.activeLineCount <= 0) blocks.push(moveBlock('order_empty', 'This order has nothing on it.'));
    const balance = order.total - order.paidTotal;
    if (balance > 0) {
      const permission = move.overrides?.balance_due;
      const holder =
        permission !== undefined && request.overrides?.includes('balance_due')
          ? holderOf(permission, request)
          : undefined;
      if (holder === undefined) {
        blocks.push(moveBlock('balance_due', 'This order is not fully paid yet.', permission));
      } else {
        overrides.push('balance_due');
        approverUsed ||= holder === 'approver';
      }
    }
    if (balance < 0) blocks.push(moveBlock('refund_due', 'Money is still owed to the customer on this order.'));
  }
  if (target.phase === 'voided') {
    if (order.paidTotal !== 0) {
      blocks.push(moveBlock('payments_outstanding', 'Settle the money already taken on this order first.'));
    }
    if (order.hasPendingPayment) {
      blocks.push(moveBlock('payment_pending', 'A payment on this order is still pending.'));
    }
  }
  if (target.phase !== 'open') {
    const point = target.phase === 'completed' ? hookPoints.orderBeforeComplete : hookPoints.orderBeforeVoid;
    const outcome = context.runGuards(point, { ...order });
    if (!outcome.ok) {
      for (const { module, guard, reason: code, message } of outcome.blocks) {
        blocks.push({ code, message, module, guard });
      }
    }
  }

  const approvedByUserId = approverUsed ? request.approver?.userId : undefined;
  return {
    legal: true,
    move: {
      from: current.key,
      to: target.key,
      phase: target.phase,
      ...(approvedByUserId === undefined ? {} : { approvedByUserId }),
      overrides,
    },
    blocks,
  };
}

function verdictOf(judged: JudgedMove): MoveDecision {
  if (!judged.legal) return { ok: false, kind: 'illegal', blocks: [judged.block] };
  if (judged.blocks.length > 0) return { ok: false, kind: 'blocked', blocks: judged.blocks };
  return { ok: true, move: judged.move };
}

/**
 * May this order make this move? Pure and never throws. The till asks before it shows or makes a move, the server
 * asks again before it stores one, and both get the same answer from the same code.
 */
export function decideOrderMove(context: WorkflowContext, request: MoveRequest): MoveDecision {
  return verdictOf(judgeMove(context, request));
}

/** Runs every rule on a creation. Shared by the live verdict and the sync rules; prefer `decideOrderCreate`. */
export function judgeCreate(context: WorkflowContext, request: CreateRequest): JudgedMove {
  const flow = context.flowFor(request.order);
  if (!flow) return { legal: false, block: FLOW_UNKNOWN };
  if (request.to !== flow.initial) {
    const message = `A new order starts as "${flow.initial}", not "${request.to}".`;
    return { legal: false, block: moveBlock('initial_state_mismatch', message) };
  }
  const blocks: MoveBlock[] = [];
  if (!context.isEnabled(request.order.module)) blocks.push(MODULE_DISABLED);
  const holder = holderOf(corePermissions.ordersProcess, request);
  if (holder === undefined) blocks.push(permissionMissing(corePermissions.ordersProcess));
  const approvedByUserId = holder === 'approver' ? request.approver?.userId : undefined;
  return {
    legal: true,
    move: {
      to: flow.initial,
      phase: 'open',
      ...(approvedByUserId === undefined ? {} : { approvedByUserId }),
      overrides: [],
    },
    blocks,
  };
}

/** May this order be created in this state? Checks the module, the initial state and `orders.process` only. */
export function decideOrderCreate(context: WorkflowContext, request: CreateRequest): MoveDecision {
  return verdictOf(judgeCreate(context, request));
}

/**
 * Judges the move an order makes by itself after a payment. Undefined when nothing is due (a balance remains, no
 * money was taken, or the state has no automatic move). A block leaves the order open; the payment stays.
 */
export function automaticMove(context: WorkflowContext, order: OrderView, actor?: Actor): MoveDecision | undefined {
  if (order.paidTotal === 0 || order.total !== order.paidTotal) return undefined;
  const moves = context.flowFor(order)?.moves;
  const move = moves?.find((m) => m.from === order.status && m.automatic === 'fully_paid');
  return move && decideOrderMove(context, { order, to: move.to, actor, automatic: true });
}
