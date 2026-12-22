// System: background jobs and the audit log (spec 0003, Sync and system).
import type { JobId, TillId, UserId } from '@stackpos/core';
import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { appendOnlyBase, base, fk, inet, occurredAt, requiredText, timestamptz, v7Check } from './columns.js';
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

/** A background job for the jobs role. Pruned by DELETE once old, so never pulled. */
export const jobs = pgTable(
  'jobs',
  {
    ...base<JobId>(),
    type: requiredText('type'),
    status: requiredText('status'),
    params: jsonb('params')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    runAt: timestamptz('run_at').notNull().defaultNow(),
    lockedAt: timestamptz('locked_at'),
    lockedBy: text('locked_by'),
    lastError: text('last_error'),
    result: jsonb('result').$type<Record<string, unknown>>(),
    resultFile: text('result_file'),
    createdByUserId: fk<UserId>('created_by_user_id', () => users.id),
    finishedAt: timestamptz('finished_at'),
  },
  (t) => [
    v7Check('jobs', t.id),
    index('jobs_status_run_at_idx').on(t.status, t.runAt),
    index('jobs_created_by_user_id_idx').on(t.createdByUserId),
  ],
);
