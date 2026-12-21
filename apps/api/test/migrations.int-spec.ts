// Migrations on boot: api role only, under a database wide advisory lock (spec 0001, rule 5).
import { inject } from 'vitest';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { MIGRATION_LOCK_KEY, runMigrations } from '../src/database/migrate.js';
import { bootApp, testEnv } from './support/app.js';
import { freshEmptyDatabase, query } from './support/test-database.js';

const silent = new Logger('test');
silent.log = () => undefined;

async function migrationsTableExists(url: string) {
  const { rows } = await query<{ exists: boolean }>(
    url,
    `SELECT to_regclass('drizzle.__drizzle_migrations') IS NOT NULL AS "exists"`,
  );
  return rows[0]?.exists;
}

describe('runMigrations', () => {
  let url: string;
  let pool: pg.Pool;

  beforeEach(async () => {
    url = await freshEmptyDatabase(inject('testDatabase'), 'lock');
    pool = new pg.Pool({ connectionString: url, max: 2 });
  });
  afterEach(async () => pool?.end());

  it('creates the migrations table on an empty database', async () => {
    await runMigrations(pool, drizzle({ client: pool }), silent);
    expect(await migrationsTableExists(url)).toBe(true);
  });

  it('waits while another process holds the migration lock, then finishes', async () => {
    const holder = new pg.Client({ connectionString: url });
    await holder.connect();
    await holder.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);

    let finished = false;
    const run = runMigrations(pool, drizzle({ client: pool }), silent).then(() => {
      finished = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(finished).toBe(false);

    await holder.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    await holder.end();
    await run;
    expect(finished).toBe(true);
  });

  it('releases the lock afterwards, so the next process does not hang', async () => {
    await runMigrations(pool, drizzle({ client: pool }), silent);
    const { rows } = await query<{ n: number }>(
      url,
      `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND objid = $1`,
      [MIGRATION_LOCK_KEY],
    );
    expect(rows[0]?.n).toBe(0);
  });

  it('lets two processes migrate at the same time without failing', async () => {
    const other = new pg.Pool({ connectionString: url, max: 2 });
    try {
      await Promise.all([
        runMigrations(pool, drizzle({ client: pool }), silent),
        runMigrations(other, drizzle({ client: other }), silent),
      ]);
    } finally {
      await other.end();
    }
    expect(await migrationsTableExists(url)).toBe(true);
  });
});

describe('migrate on boot', () => {
  let app: NestFastifyApplication | undefined;
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('the api role migrates an empty database on boot and is ready', async () => {
    const url = await freshEmptyDatabase(inject('testDatabase'), 'bootapi');
    app = await bootApp(testEnv({ APP_ROLE: 'api', DATABASE_URL: url }));
    expect(await migrationsTableExists(url)).toBe(true);
    expect((await app.inject({ method: 'GET', url: '/api/readyz' })).statusCode).toBe(200);
  });

  it('the jobs role never migrates, even on an empty database', async () => {
    const url = await freshEmptyDatabase(inject('testDatabase'), 'bootjobs');
    app = await bootApp(testEnv({ APP_ROLE: 'jobs', DATABASE_URL: url }));
    expect(await migrationsTableExists(url)).toBe(false);
  });
});
