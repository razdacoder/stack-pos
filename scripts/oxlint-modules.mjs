// Regenerates the per module oxlint overrides in .oxlintrc.json (spec 0004): a module package
// may import only its own name, never another module or @stackpos/db, and its ./domain stays
// pure. Run after adding a module: `node scripts/oxlint-modules.mjs`.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const configPath = path.join(root, '.oxlintrc.json');
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const keys = readdirSync(path.join(root, 'packages/modules'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

// Apps and modules reach Astryx and StyleX only through @stackpos/ui (spec 0005, AC-11).
const kitBan = {
  group: ['@astryxdesign/*', '@astryxdesign/**', '@stylexjs/*', '@stylexjs/**'],
  message: 'Import UI from @stackpos/ui, never Astryx or StyleX directly (spec 0005).',
};

const moduleBans = (key) => [
  {
    group: ['@stackpos/module-*', '@stackpos/module-*/**', `!@stackpos/module-${key}`, `!@stackpos/module-${key}/**`],
    message: 'Modules never import each other (spec 0004).',
  },
  {
    group: ['@stackpos/db', '@stackpos/db/**'],
    message: `Database code lives in apps/api/src/modules/${key} (spec 0004).`,
  },
  kitBan,
];
const pureBans = [
  {
    group: ['react', 'react/**', '@tauri-apps/**', 'node:*', 'node:*/**', '@stackpos/ui', '@stackpos/ui/**'],
    message: "A module's ./domain stays pure: no UI, no Tauri, no Node (spec 0004).",
  },
];

const generated = keys.flatMap((key) => [
  {
    files: [`packages/modules/${key}/**`],
    rules: { 'no-restricted-imports': ['error', { patterns: moduleBans(key) }] },
  },
  {
    files: [`packages/modules/${key}/src/domain/**`],
    excludeFiles: [`packages/modules/${key}/src/domain/**/*.spec.ts`],
    rules: { 'no-restricted-imports': ['error', { patterns: [...moduleBans(key), ...pureBans] }] },
  },
]);
config.overrides = [
  ...config.overrides.filter((o) => !o.files.some((f) => f.startsWith('packages/modules/'))),
  ...generated,
];
writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
console.log(`oxlint: module overrides for ${keys.join(', ')}`);
