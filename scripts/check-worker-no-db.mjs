// Spec 0001 rule 1: the worker must never depend on a Postgres driver, directly or through another crate.
// Run with `pnpm check:worker-no-db`. CI runs it on every push and pull request.
import { execFileSync } from 'node:child_process';

const FORBIDDEN = ['sqlx', 'tokio-postgres', 'postgres', 'diesel', 'pq-sys', 'libpq', 'sea-orm'];

const tree = execFileSync('cargo', ['tree', '-p', 'worker', '--prefix', 'none', '-e', 'normal,build'], {
  encoding: 'utf8',
});

const crates = new Set(tree.split('\n').map((line) => line.trim().split(' ')[0]));
const found = FORBIDDEN.filter((name) => crates.has(name));

if (found.length > 0) {
  console.error(`crates/worker depends on a database driver: ${found.join(', ')}. Only NestJS may touch Postgres.`);
  process.exit(1);
}
console.log('crates/worker has no database driver dependency.');
