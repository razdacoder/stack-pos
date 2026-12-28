// A real API on its own new database, for the till's Rust tests (spec 0008, Milestone 5). Run `pnpm build` first.
//
// Prints `{"url": …, "cookie": …}` once it answers, with the owner signed in. `--empty` leaves the database without a
// shop, for a test that sets one up in the wizard (spec 0009, AC-24): the line then has no cookie, and SETUP_CODE and
// PUBLIC_URL come from the environment. Then it takes one JSON command per line on stdin and answers each with one line:
//   {"cmd":"sql","text":"…"}  runs SQL and answers {"rows": […]}
//   {"cmd":"backup"}          keeps a copy of the database as it is now
//   {"cmd":"restore"}         puts that copy back under a new pull epoch, as a restored server would be
// It ends, and drops its databases, when stdin closes. Never touches the dev database `stackpos`.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { devOwner } from './dev-shop.mjs';

const isEmpty = process.argv.includes('--empty');
const api = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (!process.env.TEST_DATABASE_URL) {
  try {
    process.loadEnvFile(path.join(api, '.env'));
  } catch {
    // The next check says what is missing.
  }
}
const maintenance = process.env.TEST_DATABASE_URL;
if (!maintenance) throw new Error('TEST_DATABASE_URL is not set (see apps/api/.env.example)');
if (new URL(maintenance).pathname === '/stackpos') throw new Error('TEST_DATABASE_URL names the dev database');

const name = `stackpos_till_${Date.now().toString(36)}_${process.pid.toString(36)}`;
const backup = `${name}_backup`;
const databaseUrl = (() => {
  const url = new URL(maintenance);
  url.pathname = `/${name}`;
  return url.toString();
})();

async function admin(...statements) {
  const client = new pg.Client({ connectionString: maintenance });
  await client.connect();
  try {
    for (const text of statements) await client.query(text);
  } finally {
    await client.end();
  }
}

async function sql(text) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const result = await client.query(text);
    return (Array.isArray(result) ? result.at(-1) : result).rows;
  } finally {
    await client.end();
  }
}

async function freePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

const port = await freePort();
const url = `http://127.0.0.1:${port}`;
const env = {
  PATH: process.env.PATH,
  APP_ROLE: 'api',
  PORT: String(port),
  LOG_LEVEL: 'error',
  APP_VERSION: 'till-test',
  DATABASE_URL: databaseUrl,
  WORKER_URL: 'http://127.0.0.1:9',
  WORKER_TOKEN: 't'.repeat(32),
  FILES_DIR: path.join(tmpdir(), 'stackpos-test-files'),
  PUBLIC_URL: process.env.PUBLIC_URL ?? 'http://localhost:3100',
  ...(process.env.SETUP_CODE ? { SETUP_CODE: process.env.SETUP_CODE } : {}),
};

let server;
async function start() {
  server = spawn(process.execPath, [path.join(api, 'dist/main.js')], {
    env: { ...env, NODE_ENV: 'test' },
    stdio: ['ignore', 'ignore', 2],
  });
  // Code 0 is a restart asked for in the app; whatever supervises the server starts it again.
  server.once('exit', (code) => {
    if (code === 0) start().catch((error) => console.error(error));
  });
  for (let i = 0; i < 300; i += 1) {
    if (server.exitCode !== null) throw new Error('the API did not start');
    const answer = await fetch(`${url}/api/v1/branding`).catch(() => undefined);
    if (answer?.ok) return;
    await wait(100);
  }
  throw new Error('the API did not answer in time');
}

/** The owner's session cookie, as the dashboard would send it. */
async function signIn() {
  const { email, password } = devOwner;
  const answer = await fetch(`${url}/api/v1/auth/sign-in`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!answer.ok) throw new Error(`the owner could not sign in: ${answer.status}`);
  return answer.headers.getSetCookie()[0].split(';')[0];
}

async function stop() {
  if (!server || server.exitCode !== null) return;
  const ended = once(server, 'exit');
  server.kill('SIGKILL');
  await ended;
}

/** `FORCE` may not end autovacuum, which belongs to the superuser. It leaves a small database within moments. */
async function drop(database) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await admin(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
      return;
    } catch (error) {
      if (error?.code !== '42501' || attempt === 50) throw error;
      await wait(100);
    }
  }
}
const copy = (to, from) => `CREATE DATABASE "${to}" TEMPLATE "${from}"`;

const commands = {
  sql: async ({ text }) => ({ rows: await sql(text) }),
  backup: async () => {
    await stop();
    await drop(backup);
    await admin(copy(backup, name));
    await start();
    return {};
  },
  restore: async () => {
    await stop();
    await drop(name);
    await admin(copy(name, backup));
    await sql('UPDATE business SET pull_epoch = gen_random_uuid()');
    await start();
    return {};
  },
};

const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);

// Every way out drops the databases, also when the test that started this was killed: its end of stdin closes.
try {
  await admin(`CREATE DATABASE "${name}" TEMPLATE template0 ENCODING 'UTF8' LOCALE 'C'`);
  if (isEmpty) {
    await start();
    say({ url });
  } else {
    const seed = spawn(process.execPath, [path.join(api, 'scripts/db-seed-dev.mjs')], {
      env: { ...env, NODE_ENV: 'development' },
      stdio: ['ignore', 'ignore', 2],
    });
    const [code] = await once(seed, 'exit');
    if (code !== 0) throw new Error('the seed failed');
    await start();
    say({ url, cookie: await signIn() });
  }
  for await (const line of createInterface({ input: process.stdin })) {
    const command = JSON.parse(line);
    try {
      say(await commands[command.cmd](command));
    } catch (error) {
      say({ error: String(error?.message ?? error) });
    }
  }
} finally {
  await stop();
  await drop(name);
  await drop(backup);
}
