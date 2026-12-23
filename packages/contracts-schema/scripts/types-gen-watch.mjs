// `pnpm dev`: regenerates the contracts schema and pos-types when `tsc --watch` rebuilds the core
// contracts or a module's domain (specs 0002, 0004). Unchanged output is never rewritten, so nothing
// downstream rebuilds needlessly.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, watch } from 'node:fs';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(new URL('..', import.meta.url));
const packages = fileURLToPath(new URL('../..', import.meta.url));
const root = fileURLToPath(new URL('../../..', import.meta.url));
const modules = readdirSync(`${packages}modules`).map((key) => `${packages}modules/${key}/dist/domain`);
const dirs = [`${packages}core/dist/contracts`, `${packages}core/dist/values`, ...modules];

function regenerate() {
  const emit = spawnSync('node', ['scripts/emit.mjs'], { cwd: self, stdio: 'inherit' });
  if (emit.status !== 0) return;
  spawnSync('cargo', ['run', '-q', '-p', 'pos-types-codegen'], { cwd: root, stdio: 'inherit' });
}

let timer;
const schedule = () => {
  clearTimeout(timer);
  timer = setTimeout(regenerate, 300);
};

for (const dir of dirs) {
  if (existsSync(dir)) watch(dir, { recursive: true }, schedule);
}
console.log('contracts: watching the core contracts and every module domain');
regenerate();
