import type { OrderView } from './decide.js';
import { findState } from './flow.js';
import type { OrderFlow } from './order-flow.js';

/**
 * What may still happen to an order besides moving it. Lines change only while it is open. Money may be taken while
 * it is open, or after completion when a balance was allowed to remain.
 */
export function orderAccess(
  flow: OrderFlow,
  order: Pick<OrderView, 'status' | 'total' | 'paidTotal'>,
): { canEdit: boolean; canPay: boolean } {
  const phase = findState(flow, order.status)?.phase;
  const canEdit = phase === 'open';
  return { canEdit, canPay: canEdit || (phase === 'completed' && order.total > order.paidTotal) };
}
