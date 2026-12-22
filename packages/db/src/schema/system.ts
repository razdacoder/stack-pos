// System: the audit log (spec 0003, Sync and system).
import type { TillId, UserId } from '@stackpos/core';
import { sql } from 'drizzle-orm';
import { index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { appendOnlyBase, fk, inet, occurredAt, requiredText, v7Check } from './columns.js';
import { tills } from './setup.js';
import { users } from './staff.js';

/** Who did what. Append only and kept forever; `changes` never carries personal data values. */
export const auditLog = pgTable(
  'audit_log',
  {
    ...appendOnlyBase(),
    actorUserId: fk<UserId>('actor_user_id', () => users.id),
    tillId: fk<TillId>('till_id', () => tills.id),
    action: requiredText('action'),
    entity: requiredText('entity'),
    entityId: uuid('entity_id'),
    changes: jsonb('changes')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    ip: inet('ip'),
    requestId: text('request_id'),
    occurredAt: occurredAt(),
  },
  (t) => [
    v7Check('audit_log', t.id),
    index('audit_log_entity_entity_id_idx').on(t.entity, t.entityId),
    index('audit_log_occurred_at_idx').on(t.occurredAt),
    index('audit_log_actor_user_id_idx').on(t.actorUserId),
    index('audit_log_till_id_idx').on(t.tillId),
  ],
);
