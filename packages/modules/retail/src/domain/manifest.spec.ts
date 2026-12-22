import { readFileSync } from 'node:fs';
import { checkModuleRegistry } from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { retailModule } from './index.js';

const manifestSchema = z.object({ stackpos: z.object({ key: z.string(), vocabulary: z.array(z.string()) }) });
const pkg = manifestSchema.parse(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')));

describe('retail manifest', () => {
  it('matches package.json stackpos, the single source the boundary check reads', () => {
    expect(retailModule.key).toBe(pkg.stackpos.key);
    expect([...retailModule.vocabulary]).toEqual(pkg.stackpos.vocabulary);
  });

  it('is a valid registry entry and its settings parse {}', () => {
    expect(checkModuleRegistry([retailModule])).toEqual([]);
    expect(retailModule.settings.safeParse({}).success).toBe(true);
  });
});
