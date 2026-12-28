import type { BranchId, EntityId, SyncEventId, TillId } from '@stackpos/core';
import type { z } from 'zod';
import type { Transaction } from '../module-system/event-bus.js';
import type { TransactionEvents } from '../module-system/unit-of-work.js';

/** The till a batch speaks for: the sender itself, or one it replaced. */
export interface SourceTill {
  readonly id: TillId;
  readonly branchId: BranchId;
  /** Who holds the orders this till makes: itself, or the till that replaced it in the same branch. */
  readonly holderId: TillId;
}

/** What an applier works with. Everything it writes commits or rolls back with the event's receipt. */
export interface ApplyContext {
  readonly tx: Transaction;
  readonly events: TransactionEvents;
  readonly till: SourceTill;
  readonly eventId: SyncEventId;
  readonly entity: string;
  readonly entityId: EntityId;
}

/** `conflict`: stored, and flagged for a manager. */
export type ApplyOutcome = 'applied' | 'conflict';

/**
 * Applies one type of till event (spec 0008). `schema` checks the payload first. To refuse an event, throw
 * `EventRejected`: it is kept and tried again later, never lost.
 */
export interface SyncApplier<P = unknown> {
  readonly type: string;
  readonly schema: z.ZodType<P>;
  apply(payload: P, context: ApplyContext): Promise<ApplyOutcome>;
}

/** Keeps an applier's payload type while it is written, and drops it for the registry. */
export function defineSyncApplier<P>(applier: SyncApplier<P>): SyncApplier {
  return applier as SyncApplier;
}
