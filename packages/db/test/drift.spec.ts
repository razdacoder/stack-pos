// AC-18: the committed Drizzle schema and the migrations folder never drift apart.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const packageRoot = join(import.meta.dirname, '..');

describe('migrations drift', () => {
  it('drizzle-kit generate against the committed schema writes no new migration', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'stackpos-drift-'));
    try {
      const out = join(scratch, 'drizzle');
      cpSync(join(packageRoot, 'drizzle'), out, { recursive: true });
      const before = readdirSync(out).toSorted();
      const output = execFileSync(
        'pnpm',
        [
          'exec',
          'drizzle-kit',
          'generate',
          '--dialect',
          'postgresql',
          '--schema',
          './src/schema/index.ts',
          '--out',
          out,
        ],
        { cwd: packageRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      );
      // Lists what drizzle-kit wrote, so a failure names the migration to generate and commit.
      const written = readdirSync(out).filter((entry) => !before.includes(entry));
      expect(written.length === 0 ? [] : [`run db:generate and commit it`, ...written, output]).toEqual([]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }, 60_000);
});
