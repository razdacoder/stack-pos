// `node --test scripts/`: the core boundary rules (spec 0004, AC-16).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  applyAllowlist,
  bannedWords,
  importFailures,
  importsOf,
  inCoreArea,
  inOrderWriteScan,
  inStyleScan,
  ORDER_WRITER,
  orderWriteHits,
  packageFailures,
  rawStyleHits,
  rawStyleProblems,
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
  assert.equal(inCoreArea('apps/dashboard/src/routes/_app/_modules/laundry/index.tsx'), false);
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
  const file = 'apps/dashboard/src/routes/_app/_modules/laundry/index.tsx';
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

// Spec 0005, AC-11: apps and modules style with tokens only.
const styles = (file, text) => rawStyleHits(file, text).map((h) => [h.rule, h.style, h.line]);

void test('the raw style scan reads app and module source, never generated files', () => {
  assert.equal(inStyleScan('apps/dashboard/src/routes/index.tsx'), true);
  assert.equal(inStyleScan('apps/pos-desktop/src/App.tsx'), true);
  assert.equal(inStyleScan('packages/modules/retail/src/till/index.tsx'), true);
  assert.equal(inStyleScan('apps/dashboard/src/routeTree.gen.ts'), false);
  assert.equal(inStyleScan('apps/api/src/generated/client.ts'), false);
  assert.equal(inStyleScan('apps/dashboard/src/styles.css'), false);
  assert.equal(inStyleScan('apps/dashboard/e2e/branding.e2e.ts'), false);
  assert.equal(inStyleScan('packages/ui/src/components/BrandMark/BrandMark.tsx'), false);
  assert.equal(inStyleScan('apps/pos-desktop/src/vite-env.d.ts'), false);
});

void test('rawStyleProblems flags every raw color form and arbitrary values, but allows var(--token)', () => {
  assert.deepEqual(
    rawStyleProblems('text-[#0f766e] bg-[rgb(0,0,0)] rgba(1,2,3,.5) hsl(1 2% 3%) oklch(0.5 0.1 200) #fff').map((p) => [
      p.kind,
      p.style,
    ]),
    [
      ['raw-color', '#0f766e'],
      ['raw-color', 'rgb('],
      ['raw-color', 'rgba('],
      ['raw-color', 'hsl('],
      ['raw-color', 'oklch('],
      ['raw-color', '#fff'],
      ['arbitrary-value', '-[#0f766e]'],
      ['arbitrary-value', '-[rgb(0,0,0)]'],
    ],
  );
  assert.deepEqual(rawStyleProblems('p-[13px] w-[var(--size-card)] bg-surface text-secondary'), [
    { style: '-[13px]', kind: 'arbitrary-value' },
  ]);
  assert.deepEqual(rawStyleProblems('mx-auto max-w-5xl p-8 border-border'), []);
});

void test('a raw color or arbitrary value in className fails, in strings, templates and conditionals', () => {
  const file = 'apps/dashboard/src/a.tsx';
  assert.deepEqual(
    styles(
      file,
      [
        'export const A = ({ on }: { on: boolean }) => (',
        '  <div className="p-[13px]">',
        '    <span className={`text-secondary ${on ? "bg-[#123]" : "bg-surface"}`} />',
        '    <p className={on ? "text-[hsl(1_2%_3%)]" : "text-primary"} />',
        '  </div>',
        ');',
      ].join('\n'),
    ),
    [
      ['arbitrary-value', '-[13px]', 2],
      ['raw-color', '#123', 3],
      ['arbitrary-value', '-[#123]', 3],
      ['raw-color', 'hsl(', 4],
      ['arbitrary-value', '-[hsl(1_2%_3%)]', 4],
    ],
  );
});

void test('inline style literals, class helpers and class name variables are scanned too', () => {
  const file = 'packages/modules/retail/src/till/a.tsx';
  assert.deepEqual(
    styles(
      file,
      [
        'const buttonClass = "rounded-[3px]";',
        'const SIZE_CLASSES = { small: "h-6", big: "h-[52px]" };',
        'export const A = () => <div style={{ color: "#ff0000", background: "rgb(1, 2, 3)" }} className={cn("p-2", "m-[7px]")} />;',
      ].join('\n'),
    ),
    [
      ['arbitrary-value', '-[3px]', 1],
      ['arbitrary-value', '-[52px]', 2],
      ['raw-color', '#ff0000', 3],
      ['raw-color', 'rgb(', 3],
      ['arbitrary-value', '-[7px]', 3],
    ],
  );
});

void test('strings that are not styles are left alone: placeholders, test data, links and copy', () => {
  const file = 'apps/dashboard/src/a.tsx';
  assert.deepEqual(
    styles(
      file,
      [
        'const accent = "#0f766e";',
        'expect(parse("rgb(1,2,3)")).toBe(false);',
        'export const A = () => (',
        '  <>',
        '    <input placeholder="#0f766e" className="w-full" />',
        '    <a href="#main">Skip</a>',
        '    <p>Use a color like #0f766e or rgb(15, 118, 110).</p>',
        '  </>',
        ');',
      ].join('\n'),
    ),
    [],
  );
});

void test('style allowlist entries excuse one file and value, and go stale when they match nothing', () => {
  const hits = rawStyleHits('apps/dashboard/src/a.tsx', 'export const A = () => <div className="h-[52px] w-[3px]" />;');
  const allow = [
    { path: 'apps/dashboard/src/a.tsx', style: '-[52px]' },
    { path: 'apps/dashboard/src/b.tsx', style: '-[1px]' },
    { path: 'packages/core/src/a.ts', word: 'laundry' },
  ];
  const { failures, stale } = applyAllowlist(hits, allow, 'style');
  assert.deepEqual(
    failures.map((f) => f.style),
    ['-[3px]'],
  );
  // The word entry belongs to the word scan, so the style pass never calls it stale.
  assert.deepEqual(stale, [{ path: 'apps/dashboard/src/b.tsx', style: '-[1px]' }]);
});

const DB = "import { schema } from '@stackpos/db';\n";
const writes = (text) => orderWriteHits('apps/api/src/a.ts', text).map((h) => h.problem);

void test('a second order writer fails, whatever it calls the table', () => {
  assert.deepEqual(writes(`${DB}tx.insert(schema.orders).values(row);`), ['inserts into orders']);
  assert.deepEqual(writes(`${DB}tx.insert(schema['orderStatusEvents']).values(row);`), [
    'inserts into order_status_events',
  ]);
  assert.deepEqual(writes("import { schema as s } from '@stackpos/db'; tx.insert(s.orders);"), ['inserts into orders']);
  assert.deepEqual(writes("import * as db from '@stackpos/db'; tx.insert(db.schema.orders);"), ['inserts into orders']);
  assert.deepEqual(writes(`${DB}const o = schema.orders; tx.update(o).set({ status: 'x' });`), ['sets orders.status']);
  assert.deepEqual(writes(`${DB}const { orders: o } = schema; tx.update(o).set({ 'invoiceNo': 1 });`), [
    'sets orders.invoiceNo',
  ]);
  assert.deepEqual(writes(`${DB}const p = o; const o = schema.orders; tx.insert(p);`), ['inserts into orders']);
});

void test('an order update this check cannot read fails', () => {
  const unread = ['updates orders with values this check cannot read'];
  assert.deepEqual(writes(`${DB}tx.update(schema.orders).set({ ...row });`), unread);
  assert.deepEqual(writes(`${DB}tx.update(schema.orders).set(values);`), unread);
  assert.deepEqual(writes(`${DB}tx.update(schema.orders).set({ [key]: 1 });`), unread);
  assert.deepEqual(writes(`${DB}const q = tx.update(schema.orders);`), unread);
});

void test('raw SQL that writes an order table fails', () => {
  assert.deepEqual(writes('tx.execute(sql`UPDATE orders SET status = ${s}`);'), ['writes orders in raw SQL']);
  assert.deepEqual(writes('pool.query(\'insert into "order_status_events" (id) values ($1)\');'), [
    'writes order_status_events in raw SQL',
  ]);
  assert.deepEqual(writes(`${DB}tx.execute(sql\`update \${schema.orders} set status = 'x'\`);`), [
    'writes orders in raw SQL',
  ]);
});

void test('reads, other tables and other order columns pass', () => {
  assert.deepEqual(writes(`${DB}tx.update(schema.orders).set({ note: 'x', updatedAt: now });`), []);
  assert.deepEqual(writes(`${DB}const o = schema.orders; tx.select().from(o).where(eq(o.status, 'open'));`), []);
  assert.deepEqual(
    writes(`${DB}tx.insert(schema.orderItems).values(row); tx.update(schema.tills).set({ status: 'x' });`),
    [],
  );
  assert.deepEqual(writes('tx.execute(sql`select * from orders for no key update`);'), []);
  assert.deepEqual(writes('const orders = new Map(); cache.insert(orders);'), []);
});

void test('the order write scan reads API source except the writer and tests, and can be allowlisted by table', () => {
  assert.equal(inOrderWriteScan('apps/api/src/modules/laundry/a.ts'), true);
  assert.equal(inOrderWriteScan(ORDER_WRITER), false);
  assert.equal(inOrderWriteScan('apps/api/src/a.spec.ts'), false);
  assert.equal(inOrderWriteScan('apps/api/test/support/seed.ts'), false);
  const hits = orderWriteHits('apps/api/src/a.ts', `${DB}tx.insert(schema.orders);`);
  const allow = [
    { path: 'apps/api/src/a.ts', write: 'orders' },
    { path: 'apps/api/src/b.ts', write: 'orders' },
  ];
  assert.deepEqual(applyAllowlist(hits, allow, 'write'), { failures: [], stale: [allow[1]] });
});
