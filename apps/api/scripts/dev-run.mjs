// Runs dist/main.js in dev (spec 0009, Setup). It starts it again when the build changes, and when it exits with code 0,
// which is how a restart asked for in the app ends. After any other exit it waits for the next build.
// `--build` also runs the compiler beside it, for the first of the two roles.
import { spawn } from 'node:child_process';
import { existsSync, watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SETTLE_MS = 300;

const api = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const main = path.join(api, 'dist/main.js');
const role = process.env.APP_ROLE ?? 'api';
const say = (text) => console.log(`[dev ${role}] ${text}`);

let server;
/** A new build came while the old process was still ending. */
let restart = false;
let stopping = false;

const compiler = process.argv.includes('--build')
  ? spawn('nest', ['build', '--watch', '--preserveWatchOutput'], { cwd: api, stdio: 'inherit' })
  : undefined;
compiler?.on('exit', (code) => {
  if (!stopping) stop(code ?? 1);
});

function start() {
  if (server || stopping || !existsSync(main)) return;
  restart = false;
  server = spawn(process.execPath, ['--env-file-if-exists=.env', 'dist/main.js'], { cwd: api, stdio: 'inherit' });
  server.on('exit', (code) => {
    server = undefined;
    if (stopping) return;
    if (code === 0 && !restart) say('exited for a restart, starting again');
    if (code === 0 || restart) start();
    else say(`stopped with code ${code}, waiting for the next build`);
  });
}

function stop(code) {
  stopping = true;
  compiler?.kill();
  if (!server) process.exit(code);
  server.on('exit', () => process.exit(code));
  server.kill();
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

let settle;
// The folder above, not dist itself: the compiler deletes and makes dist again when it starts.
watch(api, { recursive: true }, (_event, file) => {
  if (!file || !file.startsWith(`dist${path.sep}`) || !file.endsWith('.js')) return;
  clearTimeout(settle);
  settle = setTimeout(() => {
    if (server) {
      restart = true;
      server.kill();
    } else {
      start();
    }
  }, SETTLE_MS);
});
if (!compiler) start();
