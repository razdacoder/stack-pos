import type { MoveBlock } from './blocks.js';
import { defineFlow, findMove, findState, moveNotAllowed, unknownState, type Flow } from './flow.js';

/** The life of one payment (`payments.status`). */
export const paymentFlow: Flow = defineFlow({
  initial: 'pending',
  states: [
    { key: 'pending', name: 'Pending' },
    { key: 'succeeded', name: 'Succeeded' },
    { key: 'failed', name: 'Failed' },
    { key: 'voided', name: 'Voided' },
  ],
  moves: [
    { from: 'pending', to: 'succeeded', name: 'Confirm' },
    { from: 'pending', to: 'failed', name: 'Mark as failed' },
    { from: 'succeeded', to: 'voided', name: 'Void' },
  ],
});

/** May a payment go from one status to another? Who may do it is decided by the caller. */
export function decidePaymentMove(from: string, to: string): { ok: true } | { ok: false; blocks: MoveBlock[] } {
  const current = findState(paymentFlow, from);
  const target = findState(paymentFlow, to);
  if (!current || !target) return { ok: false, blocks: [unknownState(current ? to : from)] };
  if (!findMove(paymentFlow, from, to)) return { ok: false, blocks: [moveNotAllowed(current, target)] };
  return { ok: true };
}
