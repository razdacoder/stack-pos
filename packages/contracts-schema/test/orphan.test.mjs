// Spec 0004: a contract naming a module that no entry defines fails the emit.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contract } from '@stackpos/core';
import { z } from 'zod';
import { buildContractsDocument } from '../src/emit-contracts.mjs';

void test('a contract for an unknown module fails the emit', async () => {
  contract(z.object({ text: z.string() }), { id: 'GhostNote', boundary: 'common', module: 'ghost' });
  await assert.rejects(buildContractsDocument({ moduleEntries: [] }), /GhostNote \(module ghost\)/);
});
