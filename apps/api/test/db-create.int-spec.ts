// `pnpm db:create` (scripts/db-create.mjs): idempotent, template0 + builtin C.UTF-8, clear errors.
import { inject } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { query, urlFor, workerDatabaseName } from './support/test-database.js';

const run = promisify(execFile);
const script = new URL('../scripts/db-create.mjs', import.meta.url).pathname;

async function dbCreate(databaseUrl: string | undefined) {
  const env = { ...process.env, DATABASE_URL: databaseUrl };
  if (databaseUrl === undefined) delete env.DATABASE_URL;
  try {
    const { stdout, stderr } = await run(process.execPath, [script], { env });
    return { code: 0, out: stdout + stderr };
  } catch (error) {
    const e = error as { code: number; stdout: string; stderr: string };
    return { code: e.code, out: e.stdout + e.stderr };
  }
}

describe('db:create', () => {
  const { maintenanceUrl, runId } = inject('testDatabase');
  const name = workerDatabaseName(runId, 'dbcreate');
  const target = urlFor(maintenanceUrl, name);

  afterAll(async () => {
    await query(maintenanceUrl, `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  });

  it('creates the database with the builtin C.UTF-8 locale', async () => {
    const result = await dbCreate(target);
    expect(result.code).toBe(0);
    expect(result.out).toContain(`Created database "${name}"`);
    const { rows } = await query<{ datlocprovider: string; datlocale: string }>(
      maintenanceUrl,
      'SELECT datlocprovider, datlocale FROM pg_database WHERE datname = $1',
      [name],
    );
    expect(rows[0]).toEqual({ datlocprovider: 'b', datlocale: 'C.UTF-8' });
  });

  it('is safe to run again: it reports the database exists and succeeds', async () => {
    const result = await dbCreate(target);
    expect(result.code).toBe(0);
    expect(result.out).toContain('already exists');
  });

  it('refuses a database name that is not plain lowercase', async () => {
    const result = await dbCreate(urlFor(maintenanceUrl, 'Bad-Name'));
    expect(result.code).toBe(1);
    expect(result.out).toContain('Refusing to create');
  });

  it('explains what to do when DATABASE_URL is missing', async () => {
    const result = await dbCreate(undefined);
    expect(result.code).toBe(1);
    expect(result.out).toContain('DATABASE_URL is not set');
  });
});
