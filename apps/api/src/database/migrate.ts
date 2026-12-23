import type { LoggerService } from '@nestjs/common';
import { migrationsFolder } from '@stackpos/db';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type pg from 'pg';

/** Fixed key for the database wide migration mutex (pg_advisory_lock). */
export const MIGRATION_LOCK_KEY = 7_362_001;

/**
 * Forward migrations on boot, holding a session advisory lock so two Nest processes never
 * migrate at once (spec 0001: api role only, expand then contract).
 */
export async function runMigrations(pool: pg.Pool, db: NodePgDatabase, logger: LoggerService): Promise<void> {
  const lockClient = await pool.connect();
  try {
    logger.log('Waiting for the migration lock');
    await lockClient.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    logger.log(`Applying migrations from ${migrationsFolder}`);
    await migrate(db, { migrationsFolder });
    logger.log('Migrations up to date');
  } finally {
    await lockClient.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => undefined);
    lockClient.release();
  }
}
