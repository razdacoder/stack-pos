// Sync: a receipt for every event a till pushes, so a repeat push is recognised (spec 0003, Sync and system).
import type { SyncEventId, TillId } from '@stackpos/core';
import { index, pgTable, uuid } from 'drizzle-orm/pg-core';
import { createdAt, fk, requiredText, timestamptz, updatedAt, v7Check } from './columns.js';
import { tills } from './setup.js';

/** One row per till event the server has seen, keyed by the till's event ID. Pruned after 90 days. */
export const syncReceipts = pgTable(
  'sync_receipts',
  {
    eventId: uuid('event_id').primaryKey().$type<SyncEventId>(),
    tillId: fk<TillId>('till_id', () => tills.id).notNull(),
    eventType: requiredText('event_type'),
    outcome: requiredText('outcome'),
    receivedAt: timestamptz('received_at').notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [v7Check('sync_receipts', t.eventId, 'event_id'), index('sync_receipts_till_id_idx').on(t.tillId)],
);
