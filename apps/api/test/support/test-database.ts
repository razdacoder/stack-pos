// Test databases on a real Postgres 18 (spec 0001, "Local database (dev and tests)").
// Locally that is your own server; in CI a postgres:18 service container. Never the dev `stackpos` database.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { migrationsFolder } from '@stackpos/db';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

export const TEMPLATE_DB = 'stackpos_test_template';
const PREFIX = 'stackpos_test_';
const CREATE_OPTIONS = `ENCODING 'UTF8' LOCALE_PROVIDER builtin BUILTIN_LOCALE 'C.UTF-8' LOCALE 'C'`;
/** Serialises clones across workers: Postgres refuses to copy a template while anyone is connected to it. */
const CLONE_LOCK_KEY = 7_362_101;

export interface ProvidedTestDatabase {
  maintenanceUrl: string;
  runId: string;
}

declare module 'vitest' {
  export interface ProvidedContext {
    testDatabase: ProvidedTestDatabase;
  }
}

/** `TEST_DATABASE_URL`, checked: it must name a maintenance database, never `stackpos`. */
export function maintenanceUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.TEST_DATABASE_URL;
  if (!raw) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Point it at your local Postgres 18 maintenance database, e.g. ' +
        'postgres://<you>@localhost/postgres?host=/var/run/postgresql (see apps/api/.env.example).',
    );
  }
  const name = databaseName(raw);
  if (name === 'stackpos') {
    throw new Error('TEST_DATABASE_URL names the dev database `stackpos`. Tests refuse to run there; use `postgres`.');
  }
  return raw;
}

export function databaseName(url: string): string {
  return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
}

/** The same server and credentials, a different database. */
export function urlFor(baseUrl: string, database: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${database}`;
  return url.toString();
}

export function quoteIdent(name: string): string {
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`unexpected database name ${name}`);
  return `"${name}"`;
}

/** Hash of every migration (name + SQL): the template is rebuilt only when this changes. */
export function migrationsHash(folder: string = migrationsFolder): string {
  const hash = createHash('sha256');
  for (const entry of readdirSync(folder).toSorted()) {
    const file = join(folder, entry, 'migration.sql');
    if (existsSync(file)) hash.update(entry).update('\0').update(readFileSync(file));
  }
  return hash.digest('hex');
}

async function withClient<T>(url: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export async function serverMajorVersion(url: string): Promise<number> {
  return withClient(url, async (client) => {
    const { rows } = await client.query<{ server_version_num: string }>('SHOW server_version_num');
    return Math.floor(Number(rows[0]?.server_version_num) / 10_000);
  });
}

/**
 * Drops one test database. `FORCE` may not end autovacuum, which belongs to the superuser, so a drop that meets it
 * fails with 42501. Autovacuum leaves these small databases within moments: wait and try again, for up to 5 seconds.
 */
async function dropDatabase(client: Pick<pg.Client, 'query'>, name: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await client.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`);
      return;
    } catch (error) {
      const busy = error instanceof pg.DatabaseError && error.code === '42501';
      if (!busy || attempt === 50) throw error;
      await wait(100);
    }
  }
}

async function dropDatabases(client: pg.Client, likePattern: string): Promise<string[]> {
  const { rows } = await client.query<{ datname: string }>(
    `SELECT datname FROM pg_database WHERE datname LIKE $1 ESCAPE '\\' AND datname <> $2`,
    [likePattern, TEMPLATE_DB],
  );
  for (const { datname } of rows) {
    await dropDatabase(client, datname);
  }
  return rows.map((row) => row.datname);
}

/** Leftovers from crashed runs: every `stackpos_test_%_w%` database except the template. */
export async function sweepLeftovers(url: string): Promise<string[]> {
  return withClient(url, (client) => dropDatabases(client, 'stackpos\\_test\\_%\\_w%'));
}

export async function dropRun(url: string, runId: string): Promise<string[]> {
  if (!/^[a-z0-9]+$/.test(runId)) throw new Error(`unexpected run id ${runId}`);
  return withClient(url, (client) => dropDatabases(client, `stackpos\\_test\\_${runId}\\_%`));
}

/** Build (or reuse) the migrated template. Returns true when it was rebuilt. */
export async function ensureTemplate(url: string, hash: string = migrationsHash()): Promise<boolean> {
  const current = await withClient(url, async (client) => {
    const { rows } = await client.query<{ comment: string | null }>(
      `SELECT shobj_description(oid, 'pg_database') AS comment FROM pg_database WHERE datname = $1`,
      [TEMPLATE_DB],
    );
    return rows[0];
  });
  if (current?.comment === `migrations:${hash}`) return false;

  await withClient(url, async (client) => {
    await dropDatabase(client, TEMPLATE_DB);
    await client.query(`CREATE DATABASE ${quoteIdent(TEMPLATE_DB)} TEMPLATE template0 ${CREATE_OPTIONS}`);
  });

  // The same migrator `api` runs at boot, called directly: no Nest app, no advisory lock.
  const pool = new pg.Pool({ connectionString: urlFor(url, TEMPLATE_DB), max: 1 });
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder });
  } finally {
    await pool.end();
  }

  await withClient(url, (client) =>
    client.query(`COMMENT ON DATABASE ${quoteIdent(TEMPLATE_DB)} IS 'migrations:${hash}'`),
  );
  return true;
}

function workerSlot(): string {
  return process.env.VITEST_POOL_ID ?? process.env.VITEST_WORKER_ID ?? '0';
}

/** This worker's database name: `stackpos_test_<run id>_w<N>[_<suffix>]`. */
export function workerDatabaseName(runId: string, suffix?: string): string {
  return `${PREFIX}${runId}_w${workerSlot()}${suffix ? `_${suffix}` : ''}`;
}

/** Copies the template to `name`, one clone at a time across workers (Postgres refuses while it is in use). */
async function cloneTemplate(client: pg.Client, name: string): Promise<void> {
  await client.query('SELECT pg_advisory_lock($1)', [CLONE_LOCK_KEY]);
  try {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await client.query(`CREATE DATABASE ${quoteIdent(name)} TEMPLATE ${quoteIdent(TEMPLATE_DB)}`);
        return;
      } catch (error) {
        // 55006: "source database is being accessed by other users"
        if ((error as { code?: string }).code !== '55006' || attempt >= 10) throw error;
        await new Promise((resolve) => setTimeout(resolve, 100 * attempt));
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [CLONE_LOCK_KEY]);
  }
}

/** Clone the template for this worker (once), one clone at a time across workers. Returns its URL. */
export async function cloneForWorker(provided: ProvidedTestDatabase): Promise<string> {
  const name = workerDatabaseName(provided.runId);
  await withClient(provided.maintenanceUrl, async (client) => {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (exists.rowCount) return;
    await cloneTemplate(client, name);
  });
  return urlFor(provided.maintenanceUrl, name);
}

/**
 * A fresh clone of the migrated template under its own name, for a test file that commits rows another file
 * would trip over (the single `business` row, say). Dropped with the run.
 */
export async function freshMigratedDatabase(provided: ProvidedTestDatabase, suffix: string): Promise<string> {
  const name = workerDatabaseName(provided.runId, suffix);
  await withClient(provided.maintenanceUrl, async (client) => {
    await client.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`);
    await cloneTemplate(client, name);
  });
  return urlFor(provided.maintenanceUrl, name);
}

/** A fresh, empty (never migrated) database for this worker, for "not ready yet" cases. */
export async function freshEmptyDatabase(provided: ProvidedTestDatabase, suffix: string): Promise<string> {
  const name = workerDatabaseName(provided.runId, suffix);
  await withClient(provided.maintenanceUrl, async (client) => {
    await dropDatabase(client, name);
    await client.query(`CREATE DATABASE ${quoteIdent(name)} TEMPLATE template0 ${CREATE_OPTIONS}`);
  });
  return urlFor(provided.maintenanceUrl, name);
}

export async function query<T extends pg.QueryResultRow>(url: string, sql: string, params: unknown[] = []) {
  return withClient(url, (client) => client.query<T>(sql, params));
}
