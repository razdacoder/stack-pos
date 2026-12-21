// `pnpm dev`: regenerates the contracts schema and pos-types when `tsc --watch` rebuilds the contracts
// (spec 0002). Unchanged output is never rewritten, so nothing downstream rebuilds needlessly.
import { spawnSync } from 'node:child_process';
import { existsSync, watch } from 'node:fs';
import { fileURLToPath } from 'node:url';

const core = fileURLToPath(new URL('..', import.meta.url));
const root = fileURLToPath(new URL('../../..', import.meta.url));
const dirs = ['dist/contracts', 'dist/values'].map((d) => `${core}${d}`);

function regenerate() {
  const emit = spawnSync('node', ['scripts/emit-contracts.mjs'], { cwd: core, stdio: 'inherit' });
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
console.log('contracts: watching dist/contracts and dist/values');
regenerate();
