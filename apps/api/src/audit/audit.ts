import type { EntityId, TillId } from '@stackpos/core';
import { schema } from '@stackpos/db';
import type { ChangeContext } from '../module-system/module-settings.service.js';
import type { Transaction } from '../module-system/event-bus.js';

/** What an audit row is about. */
export type AuditedEntity = 'till' | 'order' | 'business' | 'product' | 'user' | 'branch';

/**
 * One audit row. `changes` holds IDs, codes, prices, SKUs and tax: never a token, code, note, PIN, password, or
 * anything about a person, such as their name or email (specs 0008 and 0009).
 */
export async function audit(
  tx: Transaction,
  action: string,
  about: {
    entity: AuditedEntity;
    entityId: string;
    tillId?: TillId;
    changes?: Record<string, unknown>;
    /** When it happened, if that was before now: a till may have been offline. */
    occurredAt?: Date;
  },
  /** An event a till sends later has no address or request of its own. */
  context: Pick<ChangeContext, 'actorUserId'> & Partial<ChangeContext>,
): Promise<void> {
  await tx.insert(schema.auditLog).values({
    action,
    actorUserId: context.actorUserId,
    entity: about.entity,
    entityId: about.entityId as EntityId,
    tillId: about.tillId ?? null,
    changes: about.changes ?? {},
    ip: context.ip ?? null,
    requestId: context.requestId ?? null,
    occurredAt: about.occurredAt ?? new Date(),
  });
}
