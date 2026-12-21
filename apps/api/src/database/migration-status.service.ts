import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { migrationsFolder } from '@stackpos/db';
import { sql } from 'drizzle-orm';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { Database } from './database.js';

export type ReadinessCheck = { ok: true } | { ok: false; detail: string };

/** Readiness: the database answers and every local migration is recorded as applied. */
@Injectable()
export class MigrationStatus {
  private readonly localNames = readMigrationFiles({ migrationsFolder }).map((m) => m.name);

  constructor(@InjectDrizzle() private readonly db: Database) {}

  async check(): Promise<ReadinessCheck> {
    try {
      const table = await this.db.execute<{ exists: boolean }>(
        sql`SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS "exists"`,
      );
      if (!table.rows[0]?.exists) {
        return { ok: false, detail: 'migrations have not run yet' };
      }
      const applied = await this.db.execute<{ name: string | null }>(
        sql`SELECT name FROM drizzle.__drizzle_migrations`,
      );
      const appliedNames = new Set(applied.rows.map((row) => row.name));
      const pending = this.localNames.filter((name) => !appliedNames.has(name));
      return pending.length === 0 ? { ok: true } : { ok: false, detail: `pending migrations: ${pending.join(', ')}` };
    } catch (error) {
      return { ok: false, detail: `database unreachable: ${error instanceof Error ? error.message : String(error)}` };
    }
  }
}
