// Spec 0008: nothing made for tests may reach a released till. `test-keychain` keeps the till's keys in a plain file,
// so it must never be in a real build. Run with `pnpm check:release-features`.
//
// 1. No feature the till builds with by default turns `test-keychain` on, and a release build with it does not compile.
// 2. No script or workflow builds the app with it, except the `--debug` test build.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FEATURE = 'test-keychain';

/** The commands in this text that build the app with a test switch and without `--debug`. */
export function unsafeBuilds(text) {
  return text
    .replaceAll(/\\\r?\n/g, ' ')
    .split(/\r?\n|&&|;/)
    .map((command) => command.trim())
    .filter((command) => /\b(tauri|cargo)\s+(build|bundle)\b/.test(command))
    .filter((command) => command.includes(FEATURE) || command.includes('--all-features'))
    .filter((command) => !/\s--debug\b/.test(command));
}

/** The till's features, as `cargo metadata` lists them, that turn the test one on without being asked for it. */
export function defaultFeatures(features) {
  const on = new Set();
  const add = (name) => {
    if (on.has(name)) return;
    on.add(name);
    for (const next of features[name] ?? []) add(next);
  };
  add('default');
  return on;
}

function problems(root) {
  const found = [];
  const metadata = JSON.parse(
    execFileSync('cargo', ['metadata', '--no-deps', '--format-version', '1'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    }),
  );
  const till = metadata.packages.find((entry) => entry.name === 'pos-desktop');
  if (!(FEATURE in till.features)) found.push(`pos-desktop has no ${FEATURE} feature: update this check`);
  if (defaultFeatures(till.features).has(FEATURE)) found.push(`pos-desktop turns ${FEATURE} on by default`);

  const secrets = readFileSync(path.join(root, 'apps/pos-desktop/src-tauri/src/store/secrets.rs'), 'utf8');
  if (!/#\[cfg\(all\(feature = "test-keychain", not\(debug_assertions\)\)\)\]\s*compile_error!/.test(secrets)) {
    found.push(`src/store/secrets.rs no longer refuses to compile a release with ${FEATURE}`);
  }

  const workflows = path.join(root, '.github/workflows');
  const files = [
    'package.json',
    'apps/pos-desktop/package.json',
    'apps/pos-desktop/src-tauri/tauri.conf.json',
    ...readdirSync(workflows).map((name) => path.join('.github/workflows', name)),
  ];
  for (const file of files) {
    for (const command of unsafeBuilds(readFileSync(path.join(root, file), 'utf8'))) found.push(`${file}: ${command}`);
  }
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(import.meta.dirname, '..');
  const found = problems(root);
  if (found.length > 0) {
    console.error(`A released till could carry test code:\n${found.map((line) => `  ${line}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`No release build of the till turns on ${FEATURE}.`);
}
