import { Injectable } from '@nestjs/common';
import {
  corePermissions,
  DRAWER_OPENING_ENTITY,
  drawerOpenedPayloadSchema,
  type DrawerOpenedPayload,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, eq, sql } from 'drizzle-orm';
import { audit } from '../audit/audit.js';
import { StaffPermissions } from '../orders/staff-permissions.js';
import { defineSyncApplier, type ApplyContext, type ApplyOutcome, type SyncApplier } from './applier.js';
import { writeConflictOnce } from './conflicts.js';
import { EventRejected } from './failures.js';

const ACTION = 'drawer.opened';
const { auditLog } = schema;

/** Records each cash drawer opened without a sale as one audit row (spec 0010, AC-15). */
@Injectable()
export class DrawerApplier {
  readonly applier: SyncApplier;

  constructor(private readonly staff: StaffPermissions) {
    this.applier = defineSyncApplier({
      type: ACTION,
      schema: drawerOpenedPayloadSchema,
      apply: (payload, context) => this.opened(payload, context),
    });
  }

  private async opened({ userId, occurredAt }: DrawerOpenedPayload, context: ApplyContext): Promise<ApplyOutcome> {
    const { tx, till, eventId, entity, entityId } = context;
    if (entity !== DRAWER_OPENING_ENTITY) {
      throw new EventRejected('payload_invalid', 'The event is not about a drawer opening.');
    }
    // The receipt of an event is forgotten after 90 days; this row is not, so a very late repeat still adds nothing.
    const [known] = await tx
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entity, 'till'),
          sql`${auditLog.entityId} = ${till.id}`,
          eq(auditLog.action, ACTION),
          sql`${auditLog.changes} ->> 'openingId' = ${entityId}`,
        ),
      )
      .limit(1);
    if (known) return 'applied';

    await audit(
      tx,
      ACTION,
      {
        entity: 'till',
        entityId: till.id,
        tillId: till.id,
        changes: { openingId: entityId },
        occurredAt: new Date(occurredAt),
      },
      { actorUserId: userId },
    );
    // The drawer did open, so the row stays. A manager hears that this person may not do it (any more).
    const person = await this.staff.actor(tx, userId);
    if (person?.permissions.has(corePermissions.drawerOpen)) return 'applied';
    const details = { permission: corePermissions.drawerOpen, userId };
    await writeConflictOnce(tx, { tillId: till.id, eventId, entity, entityId }, 'permission_missing', details);
    return 'conflict';
  }
}
