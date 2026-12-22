vi.mock('drizzle-orm/migrator', () => ({
  readMigrationFiles: () => [{ name: '20260101000000_first' }, { name: '20260102000000_second' }],
}));

import { MigrationStatus } from './migration-status.service.js';
import type { Database } from './database.js';

/** A fake Drizzle client answering the two readiness queries in order. */
function fakeDb(answers: Array<{ rows: unknown[] } | Error>): Database {
  const execute = vi.fn<() => Promise<{ rows: unknown[] }>>(async () => {
    const next = answers.shift();
    if (!next) throw new Error('unexpected query');
    if (next instanceof Error) throw next;
    return next;
  });
  return { execute } as unknown as Database;
}

describe('MigrationStatus.check', () => {
  it('is ready when every local migration is recorded as applied', async () => {
    const db = fakeDb([
      { rows: [{ exists: true }] },
      { rows: [{ name: '20260101000000_first' }, { name: '20260102000000_second' }] },
    ]);
    await expect(new MigrationStatus(db).check()).resolves.toEqual({ ok: true });
  });

  it('names the pending migrations when some are not applied', async () => {
    const db = fakeDb([{ rows: [{ exists: true }] }, { rows: [{ name: '20260101000000_first' }] }]);
    await expect(new MigrationStatus(db).check()).resolves.toEqual({
      ok: false,
      detail: 'pending migrations: 20260102000000_second',
    });
  });

  it('is not ready when the migrations table does not exist yet', async () => {
    const db = fakeDb([{ rows: [{ exists: false }] }]);
    await expect(new MigrationStatus(db).check()).resolves.toEqual({
      ok: false,
      detail: 'migrations have not run yet',
    });
  });

  it('reports the database as unreachable instead of throwing', async () => {
    const db = fakeDb([new Error('connect ECONNREFUSED')]);
    await expect(new MigrationStatus(db).check()).resolves.toEqual({
      ok: false,
      detail: 'database unreachable: connect ECONNREFUSED',
    });
  });
});
