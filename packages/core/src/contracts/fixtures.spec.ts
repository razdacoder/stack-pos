import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { contracts } from './index.js';

// Shared with crates/pos-types/tests/fixtures.rs: both languages must agree on every file (spec 0002).
const root = join(import.meta.dirname, '../../fixtures/contracts');

function cases(id: string, kind: 'valid' | 'invalid' | 'tolerated'): [string, unknown][] {
  const dir = join(root, id, kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => [file, JSON.parse(readFileSync(join(dir, file), 'utf8')) as unknown]);
}

const ids = [...contracts._idmap.keys()].sort();

describe('contract fixtures', () => {
  it('has a fixture folder with a valid case for every contract, and no stray folders', () => {
    const missing = ids.filter((id) => cases(id, 'valid').length === 0);
    expect(missing, 'contracts without a valid fixture').toEqual([]);
    const folders = readdirSync(root).sort();
    expect(folders).toEqual(ids);
  });

  describe.each(ids)('%s', (id) => {
    const schema = contracts._idmap.get(id);
    if (!schema) throw new Error(`no schema for ${id}`);

    it.each(cases(id, 'valid'))('accepts valid/%s unchanged', (_file, value) => {
      const result = z.safeParse(schema, value);
      expect(result.success).toBe(true);
      expect(result.data).toEqual(value);
    });

    it.each(cases(id, 'invalid'))('rejects invalid/%s', (_file, value) => {
      expect(z.safeParse(schema, value).success).toBe(false);
    });

    it.each(cases(id, 'tolerated'))('tolerates tolerated/%s', (_file, value) => {
      expect(z.safeParse(schema, value).success).toBe(true);
    });
  });
});
