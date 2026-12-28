import { sql } from 'drizzle-orm';
import type { Transaction } from '../module-system/event-bus.js';

/**
 * Lets one transaction at a time work on an order's events, even before the order exists. Pushes, parked retries,
 * rechecks and takeovers all take it first, so none sees another's half done work.
 */
export async function lockEntity(tx: Transaction, entityId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${entityId}, 0))`);
}
