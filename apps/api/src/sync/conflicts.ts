import type { EntityId, SyncEventId, TillId } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Transaction } from '../module-system/event-bus.js';

/** The conflict reasons sync itself writes (spec 0008). `OrderWorkflow` writes its own. */
export type SyncConflictReason =
  | 'event_parked'
  | 'order_edit_refused'
  | 'reference_missing'
  | 'module_disabled'
  | 'permission_missing'
  | 'pricing_mismatch';

interface ConflictSource {
  readonly tillId: TillId;
  readonly eventId: SyncEventId;
  readonly entity: string;
  readonly entityId: EntityId;
}

const { syncConflicts } = schema;

/** Writes a conflict for a manager. */
export async function writeConflict(
  tx: Transaction,
  { tillId, eventId, entity, entityId }: ConflictSource,
  reason: SyncConflictReason,
  details: Record<string, unknown>,
): Promise<void> {
  await tx.insert(syncConflicts).values({ tillId, eventId, entity, entityId, reason, details });
}

/** Writes a conflict unless the same thing already has an unresolved one with this reason. */
export async function writeConflictOnce(
  tx: Transaction,
  source: ConflictSource,
  reason: SyncConflictReason,
  details: Record<string, unknown>,
): Promise<void> {
  const [open] = await tx
    .select({ id: syncConflicts.id })
    .from(syncConflicts)
    .where(
      and(
        eq(syncConflicts.entity, source.entity),
        eq(syncConflicts.entityId, source.entityId),
        eq(syncConflicts.reason, reason),
        isNull(syncConflicts.resolvedAt),
      ),
    )
    .limit(1);
  if (!open) await writeConflict(tx, source, reason, details);
}

/** Closes the unresolved conflicts of one reason, because what they reported has settled itself. */
export async function resolveConflicts(
  tx: Transaction,
  entityId: EntityId,
  reason: SyncConflictReason,
  resolution: string,
): Promise<void> {
  await tx
    .update(syncConflicts)
    .set({ resolution, resolvedAt: sql`now()` })
    .where(
      and(eq(syncConflicts.entityId, entityId), eq(syncConflicts.reason, reason), isNull(syncConflicts.resolvedAt)),
    );
}
