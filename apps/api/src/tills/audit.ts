import type { EntityId, TillId } from '@stackpos/core';
import { schema } from '@stackpos/db';
import type { ChangeContext } from '../module-system/module-settings.service.js';
import type { Transaction } from '../module-system/event-bus.js';

/** One audit row about a till or an order it changed (spec 0008, Security model). Never a token, code or note. */
export async function audit(
  tx: Transaction,
  action: string,
  about: { entity: 'till' | 'order'; entityId: string; tillId?: TillId; changes?: Record<string, unknown> },
  context: ChangeContext,
): Promise<void> {
  await tx.insert(schema.auditLog).values({
    action,
    entity: about.entity,
    entityId: about.entityId as EntityId,
    tillId: about.tillId ?? null,
    changes: about.changes ?? {},
    ip: context.ip,
    requestId: context.requestId,
    occurredAt: new Date(),
  });
}
