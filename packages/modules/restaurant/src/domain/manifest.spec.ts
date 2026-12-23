import { readFileSync } from 'node:fs';
import { checkModuleRegistry } from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { restaurantModule } from './index.js';

const manifestSchema = z.object({ stackpos: z.object({ key: z.string(), vocabulary: z.array(z.string()) }) });
const pkg = manifestSchema.parse(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')));

describe('restaurant manifest', () => {
  it('matches package.json stackpos, the single source the boundary check reads', () => {
    expect(restaurantModule.key).toBe(pkg.stackpos.key);
    expect([...restaurantModule.vocabulary]).toEqual(pkg.stackpos.vocabulary);
  });

  it('is a valid registry entry and its settings parse {}', () => {
    expect(checkModuleRegistry([restaurantModule])).toEqual([]);
    expect(restaurantModule.settings.safeParse({}).success).toBe(true);
  });
});
