// Spec 0004 AC-17: a module's contract reaches the schema with x-module, lands under
// `pos_types::modules::<key>`, and the compat gate sees a breaking change to it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { contract, defineModule } from '@stackpos/core';
import { z } from 'zod';
import { compareContracts } from '../../../scripts/contract-compat.mjs';
import { emitContracts } from '../src/emit-contracts.mjs';

const root = fileURLToPath(new URL('../../..', import.meta.url));

/** A test only module entry, shaped like a module package's `./domain`. */
const sampleEntry = async () => ({
  sampleModule: defineModule({
    key: 'sample',
    name: 'Sample',
    vocabulary: [],
    settings: z.object({}),
    permissions: [],
    guards: [],
  }),
  sampleNote: contract(z.object({ text: z.string(), count: z.int().min(0) }), {
    id: 'SampleNote',
    boundary: 'sync',
    module: 'sample',
  }),
});

const outFile = join(mkdtempSync(join(tmpdir(), 'contracts-')), 'contracts.schema.json');
const { document } = await emitContracts({ moduleEntries: [sampleEntry], outFile, format: false });

void test('the module contract is emitted with x-module beside the core contracts', () => {
  const written = JSON.parse(readFileSync(outFile, 'utf8'));
  assert.equal(written.definitions.SampleNote['x-module'], 'sample');
  assert.equal(written.definitions.SampleNote['x-boundary'], 'sync');
  assert.ok(written.definitions.SyncEnvelope, 'core contracts are still there');
});

void test('the codegen places it under pos_types::modules::sample', () => {
  const generated = execFileSync(
    'cargo',
    ['run', '-q', '-p', 'pos-types-codegen', '--', '--schema', outFile, '--stdout'],
    { cwd: root, encoding: 'utf8' },
  );
  assert.match(generated, /pub mod modules \{[\s\S]*pub mod sample \{[\s\S]*pub use crate::SampleNote;/);
});

void test('the compat gate flags a breaking change to a module contract', () => {
  const after = structuredClone(document);
  after.definitions.SampleNote.properties.text = { type: 'integer' };
  const breaking = compareContracts(document, after).map(String);
  assert.ok(
    breaking.some((b) => b.includes('SampleNote')),
    breaking.join('\n'),
  );
});
