/** Why the engine refused a move (spec 0007). A module guard's own reason may appear as a code too. */
export const moveBlockCodes = [
  'flow_unknown',
  'state_unknown',
  'order_closed',
  'move_not_allowed',
  'initial_state_mismatch',
  'module_disabled',
  'state_retired',
  'move_disabled',
  'permission_missing',
  'reason_required',
  'reason_unknown',
  'reason_note_required',
  'order_empty',
  'balance_due',
  'refund_due',
  'payments_outstanding',
  'payment_pending',
  'status_changed',
  'order_missing',
] as const;
export type MoveBlockCode = (typeof moveBlockCodes)[number];

/** One reason a move was refused. */
export interface MoveBlock {
  /** A `MoveBlockCode`, or the reason a module guard gave. */
  readonly code: string;
  /** For people. */
  readonly message: string;
  /** The permission that would clear the block, so the till knows whom to ask. */
  readonly permission?: string;
  /** Set when a module guard blocked. */
  readonly module?: string;
  readonly guard?: string;
}

/** Builds one of the engine's own blocks. */
export function moveBlock(code: MoveBlockCode, message: string, permission?: string): MoveBlock {
  return permission === undefined ? { code, message } : { code, message, permission };
}
