import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { migrationsFolder } from '@stackpos/db';
import { sql } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Database } from './database.js';

export type ReadinessCheck = { ok: true } | { ok: false; detail: string };

let localNames: string[] | undefined;

/** Readiness: the database answers and every local migration is recorded as applied. */
export async function checkMigrations(db: NodePgDatabase): Promise<ReadinessCheck> {
  localNames ??= readMigrationFiles({ migrationsFolder }).map((m) => m.name);
  try {
    const table = await db.execute<{ exists: boolean }>(
      sql`SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS "exists"`,
    );
    if (!table.rows[0]?.exists) {
      return { ok: false, detail: 'migrations have not run yet' };
    }
    const applied = await db.execute<{ name: string | null }>(sql`SELECT name FROM drizzle.__drizzle_migrations`);
    const appliedNames = new Set(applied.rows.map((row) => row.name));
    const pending = localNames.filter((name) => !appliedNames.has(name));
    return pending.length === 0 ? { ok: true } : { ok: false, detail: `pending migrations: ${pending.join(', ')}` };
  } catch (error) {
    return { ok: false, detail: `database unreachable: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** Polls `checkMigrations` until it passes or `timeoutMs` runs out. Returns the last check. */
export async function waitForMigrations(
  db: NodePgDatabase,
  options: { timeoutMs: number; intervalMs?: number },
): Promise<ReadinessCheck> {
  const deadline = Date.now() + options.timeoutMs;
  for (;;) {
    const check = await checkMigrations(db);
    if (check.ok || Date.now() >= deadline) return check;
    await new Promise((resolve) => setTimeout(resolve, options.intervalMs ?? 2000));
  }
}

/** The readiness check as an injectable, for `/api/readyz` and the status page. */
@Injectable()
export class MigrationStatus {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  check(): Promise<ReadinessCheck> {
    return checkMigrations(this.db);
  }
}
