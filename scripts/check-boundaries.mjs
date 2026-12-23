// Spec 0004: the core never imports or names a vertical module, and modules never import each
// other. Run with `pnpm check:boundaries`; CI and lefthook run it too.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  applyAllowlist,
  bannedWords,
  importFailures,
  importsOf,
  inCoreArea,
  packageFailures,
  wordHits,
} from './boundaries.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter((f) => f && existsSync(path.join(root, f)));

const packages = {};
for (const file of files.filter((f) =>
  /^(apps\/[^/]+|packages\/[^/]+|packages\/modules\/[^/]+)\/package\.json$/.test(f),
)) {
  const pkg = JSON.parse(read(file));
  packages[pkg.name] = pkg;
}

const failures = [...packageFailures(packages)];

const importScanned = files.filter(
  (f) =>
    /\.(ts|tsx|mts|mjs|js)$/.test(f) &&
    !f.endsWith('.d.ts') &&
    !/(^|\/)(generated|dist|node_modules)\//.test(f) &&
    !f.endsWith('routeTree.gen.ts') &&
    /^(apps\/[^/]+\/(src|test)|packages\/(core|db|api-client|config|ui)|packages\/modules\/[^/]+\/src)\//.test(f),
);
for (const file of importScanned) failures.push(...importFailures(file, importsOf(read(file), file)));

const banned = bannedWords(packages);
const allowFile = 'scripts/boundaries.allow.json';
const allow = existsSync(path.join(root, allowFile)) ? JSON.parse(read(allowFile)) : [];
const hits = files.filter(inCoreArea).flatMap((file) => wordHits(file, read(file), banned));
const { failures: wordFailures, stale } = applyAllowlist(hits, allow);
for (const hit of wordFailures) {
  failures.push({
    ...hit,
    message: `"${hit.word}" is a vertical word, banned in core. Fix: move this into a module, or name it in core's own words.`,
  });
}
for (const entry of stale) {
  failures.push({
    file: allowFile,
    line: 0,
    rule: 'stale-allowlist',
    message: `entry ${entry.path} / ${entry.word} matches nothing; remove it.`,
  });
}

if (failures.length > 0) {
  for (const f of failures) console.error(`${f.file}${f.line ? `:${f.line}` : ''} [${f.rule}] ${f.message}`);
  console.error(`\n${failures.length} boundary problem(s) (spec 0004).`);
  process.exit(1);
}
console.log(
  `Core boundary holds: ${importScanned.length} files' imports checked, banned words [${banned.join(', ')}].`,
);
