// `node --test scripts/`: oxlint reports the core boundary import mistakes in the editor (spec 0004, AC-16).
// oxlint overrides match on file paths, so each case plants a real file where the override applies,
// lints it with the repo's .oxlintrc.json, and removes it again.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..');
const oxlint = path.join(root, 'node_modules/.bin/oxlint');
const planted = [];

after(() => {
  for (const file of planted) rmSync(file, { force: true });
});

/** Plants one file per import at `dir`, lints them, and returns the imports oxlint restricts. */
function restrictedImports(dir, specifiers) {
  const files = specifiers.map((specifier, i) => {
    const file = path.join(root, dir, `zz-oxlint-plant-${process.pid}-${i}.ts`);
    planted.push(file);
    writeFileSync(file, `export * from '${specifier}';\n`);
    return file;
  });
  let out;
  try {
    out = execFileSync(oxlint, ['--format=unix', ...files], { cwd: root, encoding: 'utf8' });
  } catch (error) {
    // oxlint exits 1 when it reports errors; its report is still on stdout.
    out = String(error.stdout);
  }
  // The unix format prints paths relative to the repo root.
  return specifiers.filter((_, i) =>
    out
      .split('\n')
      .some((line) => line.startsWith(`${path.relative(root, files[i])}:`) && line.includes('no-restricted-imports')),
  );
}

void test('core may not import a module, bare or by subpath', () => {
  const flagged = restrictedImports('packages/core/src', [
    '@stackpos/module-retail',
    '@stackpos/module-retail/domain',
    '@stackpos/module-laundry/dashboard',
  ]);
  assert.deepEqual(flagged, [
    '@stackpos/module-retail',
    '@stackpos/module-retail/domain',
    '@stackpos/module-laundry/dashboard',
  ]);
});

void test('a module may import itself but not another module or the database', () => {
  const flagged = restrictedImports('packages/modules/laundry/src', [
    '@stackpos/module-retail',
    '@stackpos/module-retail/domain',
    '@stackpos/db',
    '@stackpos/db/schema',
    '@stackpos/module-laundry/domain',
    '@stackpos/core',
  ]);
  assert.deepEqual(flagged, [
    '@stackpos/module-retail',
    '@stackpos/module-retail/domain',
    '@stackpos/db',
    '@stackpos/db/schema',
  ]);
});

void test("a module's domain folder stays pure", () => {
  const flagged = restrictedImports('packages/modules/retail/src/domain', [
    'react',
    '@tauri-apps/api/core',
    'node:fs',
    'node:fs/promises',
    '@stackpos/module-restaurant/domain',
    'zod',
  ]);
  assert.deepEqual(flagged, [
    'react',
    '@tauri-apps/api/core',
    'node:fs',
    'node:fs/promises',
    '@stackpos/module-restaurant/domain',
  ]);
});

void test('the dashboard may not reach the database, however deep the import', () => {
  const flagged = restrictedImports('apps/dashboard/src', [
    '@stackpos/db/schema',
    'drizzle-orm/pg-core',
    'drizzle-orm/node-postgres/migrator',
    '@stackpos/api-client',
  ]);
  assert.deepEqual(flagged, ['@stackpos/db/schema', 'drizzle-orm/pg-core', 'drizzle-orm/node-postgres/migrator']);
});

void test('apps and modules reach Astryx and StyleX only through @stackpos/ui (spec 0005)', () => {
  const banned = ['@astryxdesign/core', '@astryxdesign/core/Button', '@stylexjs/stylex', '@stackpos/ui'];
  for (const dir of [
    'apps/dashboard/src',
    'apps/pos-desktop/src',
    'apps/pos-desktop/src/lib',
    'packages/modules/retail/src/till',
  ]) {
    assert.deepEqual(restrictedImports(dir, banned), banned.slice(0, 3), dir);
  }
});

void test('the UI kit itself may import Astryx, but never a module (spec 0005)', () => {
  const flagged = restrictedImports('packages/ui/src', [
    '@astryxdesign/core/Button',
    '@stylexjs/stylex',
    '@stackpos/module-retail',
  ]);
  assert.deepEqual(flagged, ['@stackpos/module-retail']);
});

void test("a module's domain folder may not import the UI kit (spec 0005)", () => {
  assert.deepEqual(restrictedImports('packages/modules/laundry/src/domain', ['@stackpos/ui', '@stackpos/core']), [
    '@stackpos/ui',
  ]);
});
