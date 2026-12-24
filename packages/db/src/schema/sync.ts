// Sync: a receipt for every event a till pushes, so a repeat push is recognised (spec 0003, Sync and system).
import type { EntityId, SyncEventId, TillId, UserId } from '@stackpos/core';
import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { base, counter, createdAt, fk, requiredText, timestamptz, updatedAt, v7Check } from './columns.js';
import { tills } from './setup.js';
import { users } from './staff.js';

/** One row per till event the server has seen, keyed by the till's event ID. Pruned after 90 days. */
export const syncReceipts = pgTable(
  'sync_receipts',
  {
    eventId: uuid('event_id').primaryKey().$type<SyncEventId>(),
    tillId: fk<TillId>('till_id', () => tills.id).notNull(),
    eventType: requiredText('event_type'),
    outcome: requiredText('outcome'),
    /** What the event was about; decides how long the receipt is kept (spec 0008). */
    entityId: uuid('entity_id').$type<EntityId>(),
    receivedAt: timestamptz('received_at').notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    v7Check('sync_receipts', t.eventId, 'event_id'),
    index('sync_receipts_till_id_idx').on(t.tillId),
    index('sync_receipts_entity_id_idx').on(t.entityId),
  ],
);

/**
 * A till event the server could not apply yet, kept raw until it can (spec 0008). Never deleted while unresolved. The
 * payload may hold an order note.
 */
export const syncParkedEvents = pgTable(
  'sync_parked_events',
  {
    eventId: uuid('event_id').primaryKey().$type<SyncEventId>(),
    tillId: fk<TillId>('till_id', () => tills.id).notNull(),
    entity: requiredText('entity'),
    /** No foreign key: the order may not exist yet. */
    entityId: uuid('entity_id').$type<EntityId>().notNull(),
    seq: counter('seq').notNull(),
    eventType: requiredText('event_type'),
    payload: jsonb('payload').$type<unknown>().notNull(),
    errorCode: requiredText('error_code'),
    /** Never carries customer data. */
    errorMessage: requiredText('error_message'),
    attempts: integer('attempts').notNull().default(1),
    lastAttemptAt: timestamptz('last_attempt_at').notNull().defaultNow(),
    /** The missing order this event needs; its arrival triggers a retry. */
    waitsForId: uuid('waits_for_id').$type<EntityId>(),
    resolvedAt: timestamptz('resolved_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    v7Check('sync_parked_events', t.eventId, 'event_id'),
    index('sync_parked_events_till_id_idx').on(t.tillId),
    index('sync_parked_events_waits_for_id_idx').on(t.waitsForId),
    index('sync_parked_events_unresolved_idx')
      .on(t.entityId, t.tillId, t.seq)
      .where(sql`${t.resolvedAt} IS NULL`),
  ],
);

/** A pushed event the server could not apply as sent (a total mismatch, say), for a manager to resolve. */
export const syncConflicts = pgTable(
  'sync_conflicts',
  {
    ...base(),
    tillId: fk<TillId>('till_id', () => tills.id).notNull(),
    eventId: uuid('event_id').$type<SyncEventId>().notNull(),
    entity: requiredText('entity'),
    entityId: uuid('entity_id'),
    reason: requiredText('reason'),
    details: jsonb('details')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    resolution: text('resolution'),
    resolvedByUserId: fk<UserId>('resolved_by_user_id', () => users.id),
    resolvedAt: timestamptz('resolved_at'),
  },
  (t) => [
    v7Check('sync_conflicts', t.id),
    index('sync_conflicts_resolved_at_idx').on(t.resolvedAt),
    index('sync_conflicts_till_id_idx').on(t.tillId),
    index('sync_conflicts_resolved_by_user_id_idx').on(t.resolvedByUserId),
  ],
);
