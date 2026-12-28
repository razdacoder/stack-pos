// `pnpm db:seed:dev` (scripts/db-seed-dev.mjs, spec 0008): seeds once, only in development.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { inject } from 'vitest';
import { bootApp, testEnv } from '../../support/app.js';
import { FakeTill } from './fake-till.js';
import { openTestDb } from '../../support/seed.js';
import { freshMigratedDatabase } from '../../support/test-database.js';
import { schema } from '@stackpos/db';

const run = promisify(execFile);
const script = new URL('../../../scripts/db-seed-dev.mjs', import.meta.url).pathname;
const seed = (url: string, NODE_ENV = 'development') =>
  run(process.execPath, [script], {
    env: {
      ...process.env,
      DATABASE_URL: url,
      NODE_ENV,
      WORKER_URL: 'http://127.0.0.1:9',
      WORKER_TOKEN: 't'.repeat(32),
      FILES_DIR: '/tmp/stackpos-test-files',
      PUBLIC_URL: 'http://localhost:3100',
    },
  });

describe('db:seed:dev', () => {
  // Starts the script three times, each a process of its own, so it needs longer than the usual test.
  it('makes a shop a till can sell in, once', { timeout: 60_000 }, async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'seeddev');
    await expect(seed(url, 'production')).rejects.toThrow(/only with NODE_ENV=development/);
    expect((await seed(url)).stdout).toContain('Dev Shop');
    await expect(seed(url)).rejects.toThrow(/already has a business/);
    const t = openTestDb(url, 2);
    const app = await bootApp(testEnv({ DATABASE_URL: url }));
    try {
      const branches = await t.db.select().from(schema.branches);
      const users = await t.db.select().from(schema.users);
      expect(branches).toHaveLength(2);
      const cashier = users.find((user) => user.name.startsWith('Bola'))!;
      const till = await FakeTill.pair(app, branches[0]!.id, cashier.id);
      expect(await till.outcomes(till.sale().events)).toEqual(['applied', 'applied', 'applied']);
    } finally {
      await app.close();
      await t.close();
    }
  });
});
