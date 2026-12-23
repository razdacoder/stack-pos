// `node --test scripts/`: the core boundary rules (spec 0004, AC-16).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAllowlist,
  bannedWords,
  importFailures,
  importsOf,
  inCoreArea,
  packageFailures,
  rustWords,
  splitWords,
  wordHits,
} from './boundaries.mjs';

const banned = ['garment', 'laundry'];
const rules = (failures) => failures.map((f) => f.rule);

void test('splitWords splits every identifier style', () => {
  assert.deepEqual(splitWords('laundryFee LaundryFee laundry_fee laundry-fee XMLHttp2'), [
    'laundry',
    'fee',
    'laundry',
    'fee',
    'laundry',
    'fee',
    'laundry',
    'fee',
    'xml',
    'http',
    '2',
  ]);
});

void test('a vertical word in a core identifier fails', () => {
  const hits = wordHits('packages/core/src/a.ts', 'export const laundryFee = 1;', banned);
  assert.deepEqual(
    hits.map((h) => [h.word, h.line]),
    [['laundry', 1]],
  );
});

void test('plurals are caught', () => {
  assert.equal(wordHits('packages/core/src/a.ts', "const x = 'garments';", banned).length, 1);
});

void test('a word only in a comment passes', () => {
  const text = '// laundry is a module\n/** garment */\nexport const fee = 1;';
  assert.deepEqual(wordHits('packages/core/src/a.ts', text, banned), []);
});

void test('a word in a JSX text or template literal fails', () => {
  assert.equal(wordHits('apps/dashboard/src/a.tsx', 'export const A = () => <p>Laundry</p>;', banned).length, 1);
  assert.equal(wordHits('apps/api/src/a.ts', 'const p = `/api/${x}/laundry`;', banned).length, 1);
});

void test('a word in a file or folder name fails', () => {
  assert.deepEqual(rules(wordHits('apps/api/src/laundry-helpers/a.ts', 'export {}', banned)), [
    'vertical-word-in-path',
  ]);
});

void test('rust: code and strings count, comments and doc comments do not', () => {
  const text =
    '/// laundry docs\n// garment\n/* laundry /* nested */ */\nfn laundry_total() { let s = "garment"; let c = \'"\'; }';
  assert.deepEqual(
    rustWords(text)
      .filter((w) => banned.includes(w.word))
      .map((w) => [w.word, w.line]),
    [
      ['laundry', 4],
      ['garment', 4],
    ],
  );
});

void test('core areas exclude module folders and generated files', () => {
  assert.equal(inCoreArea('packages/core/src/a.ts'), true);
  assert.equal(inCoreArea('apps/api/src/modules/laundry/x.ts'), false);
  assert.equal(inCoreArea('apps/api/test/modules/loading.int-spec.ts'), false);
  assert.equal(inCoreArea('apps/dashboard/src/routes/_modules/laundry/index.tsx'), false);
  assert.equal(inCoreArea('apps/dashboard/src/routeTree.gen.ts'), false);
  assert.equal(inCoreArea('packages/db/src/schema/modules/laundry.ts'), false);
  assert.equal(inCoreArea('packages/db/src/schema/sales.ts'), true);
  assert.equal(inCoreArea('crates/pos-types/src/generated.rs'), false);
  assert.equal(inCoreArea('apps/pos-desktop/src-tauri/src/lib.rs'), true);
  assert.equal(inCoreArea('docs/specs/x.md'), false);
});

void test('allowlist exempts by path plus word and flags stale entries', () => {
  const hits = wordHits('packages/core/src/a.ts', "const x = 'laundry';", banned);
  const allow = [
    { path: 'packages/core/src/a.ts', word: 'laundry', reason: 'test' },
    { path: 'packages/core/src/gone.ts', word: 'garment', reason: 'old' },
  ];
  const { failures, stale } = applyAllowlist(hits, allow);
  assert.deepEqual(failures, []);
  assert.deepEqual(stale, [allow[1]]);
});

const imports = (file, text) => importFailures(file, importsOf(text, file));

void test('core importing a module fails', () => {
  assert.deepEqual(rules(imports('packages/core/src/a.ts', "import { x } from '@stackpos/module-laundry/domain';")), [
    'core-imports-module',
  ]);
});

void test('a module importing another module or the database fails', () => {
  const file = 'packages/modules/laundry/src/till/a.tsx';
  assert.deepEqual(
    rules(imports(file, "import '@stackpos/module-retail/domain'; import { schema } from '@stackpos/db';")),
    ['module-imports-module', 'module-imports-db'],
  );
  assert.deepEqual(imports(file, "import '@stackpos/module-laundry/domain';"), []);
});

void test('a module domain must stay pure, except its tests', () => {
  const text = "import { useState } from 'react'; import fs from 'node:fs';";
  assert.deepEqual(rules(imports('packages/modules/laundry/src/domain/a.ts', text)), [
    'domain-not-pure',
    'domain-not-pure',
  ]);
  assert.deepEqual(imports('packages/modules/laundry/src/domain/a.spec.ts', text), []);
});

void test('app code reaches module folders only through the registry', () => {
  assert.deepEqual(imports('apps/api/src/main.ts', "import { serverModules } from './modules/registry.js';"), []);
  assert.deepEqual(rules(imports('apps/api/src/main.ts', "import { x } from './modules/laundry/x.js';")), [
    'app-imports-module-folder',
  ]);
  assert.deepEqual(rules(imports('apps/api/src/status/a.ts', "import { x } from '@stackpos/module-laundry/domain';")), [
    'app-imports-module-package',
  ]);
  assert.deepEqual(imports('apps/api/test/a.ts', "import { serverModules } from '../src/modules/registry.js';"), []);
});

void test('module folders never import each other', () => {
  const file = 'apps/api/src/modules/laundry/a.ts';
  assert.deepEqual(rules(imports(file, "import { x } from '../retail/x.js';")), [
    'module-folder-imports-module-folder',
  ]);
  assert.deepEqual(rules(imports(file, "import { x } from '@stackpos/module-retail/domain';")), [
    'module-folder-imports-module-package',
  ]);
  assert.deepEqual(
    imports(file, "import { x } from '@stackpos/module-laundry/domain'; import '../../module-system/a.js';"),
    [],
  );
});

void test('a module route imports only its own module', () => {
  const file = 'apps/dashboard/src/routes/_modules/laundry/index.tsx';
  assert.deepEqual(imports(file, "import { A } from '@stackpos/module-laundry/dashboard';"), []);
  assert.deepEqual(rules(imports(file, "import { A } from '@stackpos/module-retail/dashboard';")), [
    'route-imports-other-module',
  ]);
});

void test('dynamic imports count', () => {
  assert.deepEqual(
    rules(imports('packages/core/src/a.ts', "const m = await import('@stackpos/module-laundry/domain');")),
    ['core-imports-module'],
  );
});

void test('package graph rules', () => {
  const packages = {
    '@stackpos/core': { dependencies: { '@stackpos/module-laundry': 'workspace:*' } },
    '@stackpos/module-laundry': {
      stackpos: { key: 'laundry', vocabulary: ['garment'] },
      dependencies: { '@stackpos/module-retail': 'workspace:*', '@stackpos/db': 'workspace:*' },
    },
    '@stackpos/module-retail': { stackpos: { key: 'shop' } },
  };
  assert.deepEqual(rules(packageFailures(packages)), [
    'core-depends-on-module',
    'module-depends-on-module',
    'module-depends-on-db',
    'module-key-mismatch',
    'module-vocabulary-missing',
  ]);
  assert.deepEqual(bannedWords(packages), ['garment', 'laundry', 'shop']);
});

void test('packages/ui is a core area: word scan applies and it may not import a module (spec 0005)', () => {
  assert.equal(inCoreArea('packages/ui/src/components/index.ts'), true);
  assert.equal(inCoreArea('packages/ui/dist/index.js'), false);
  assert.deepEqual(rules(importFailures('packages/ui/src/a.ts', [{ spec: '@stackpos/module-retail', line: 1 }])), [
    'core-imports-module',
  ]);
  assert.deepEqual(rules(packageFailures({ '@stackpos/ui': { dependencies: { '@stackpos/module-retail': '*' } } })), [
    'core-depends-on-module',
  ]);
});

void test("a module's till may import the UI kit, its domain may not (spec 0005)", () => {
  const ui = [{ spec: '@stackpos/ui', line: 1 }];
  assert.deepEqual(importFailures('packages/modules/retail/src/till/index.tsx', ui), []);
  assert.deepEqual(rules(importFailures('packages/modules/retail/src/domain/index.ts', ui)), ['domain-not-pure']);
});
