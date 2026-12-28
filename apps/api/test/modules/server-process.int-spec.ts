// Spec 0009 with the real process (needs `nest build`): the restart after setup, the password command, and that nothing
// private is ever logged. covers: AC-4, AC-9, AC-10, AC-13.
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { branchesResponseSchema, newId, setupStatusSchema, staffResponseSchema, userIdSchema } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq } from 'drizzle-orm';
import { inject } from 'vitest';
import { openTestDb, type TestDb } from '../support/seed.js';
import { freshMigratedDatabase } from '../support/test-database.js';

const api = new URL('../..', import.meta.url).pathname;
const CODE = 'secret-setup-code';
const PASSWORD = 'secret kites over water';
const NEXT_PASSWORD = 'another secret of kites';
const PIN = '482915';
const EMAIL = 'ada@secret.example';

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

describe('the server process', () => {
  let t: TestDb;
  let url: string;
  let env: Record<string, string>;
  let base: string;
  let server: ChildProcess | undefined;
  let logs = '';

  function start(): ChildProcess {
    const child = spawn(process.execPath, ['dist/main.js'], { cwd: api, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => (logs += String(chunk)));
    child.stderr.on('data', (chunk) => (logs += String(chunk)));
    return child;
  }
  async function untilUp(): Promise<void> {
    for (let i = 0; i < 150; i += 1) {
      const up = await fetch(`${base}/setup`).catch(() => undefined);
      if (up?.ok) return;
      await wait(100);
    }
    throw new Error(`the server did not start:\n${logs}`);
  }
  const post = (path: string, body: object, cookie = '') =>
    fetch(`${base}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    url = await freshMigratedDatabase(inject('testDatabase'), 'process');
    t = openTestDb(url, 2);
    const port = await freePort();
    base = `http://127.0.0.1:${port}/api/v1`;
    env = {
      PATH: process.env['PATH'] ?? '',
      NODE_ENV: 'test',
      APP_ROLE: 'api',
      PORT: String(port),
      LOG_LEVEL: 'trace',
      DATABASE_URL: url,
      WORKER_URL: 'http://127.0.0.1:9',
      WORKER_TOKEN: 't'.repeat(32),
      FILES_DIR: '/tmp/stackpos-test-files',
      PUBLIC_URL: 'http://localhost:3100',
      SETUP_CODE: CODE,
    };
    server = start();
    await untilUp();
  });
  afterAll(async () => {
    server?.kill('SIGKILL');
    await t?.close();
  });

  it('exits with 0 after setup, and is ready once started again (AC-4)', async () => {
    const ended = once(server!, 'exit');
    const res = await post('setup', {
      code: CODE,
      business: { name: 'Ada', type: 'retail', currencyCode: 'NGN', timezone: 'Africa/Lagos', locale: 'en-NG' },
      branch: { name: 'Main', code: 'MAIN', address: '1 Secret Road' },
      owner: { name: 'Ada Secretname', email: EMAIL, password: PASSWORD, pin: PIN },
    });
    expect(res.status).toBe(201);
    expect((await ended)[0]).toBe(0);
    server = start();
    await untilUp();
    const status = setupStatusSchema.parse(await (await fetch(`${base}/setup`)).json());
    expect(status).toMatchObject({ done: true, ready: true });
  });

  it('changes a lost password from standard input and signs the owner out everywhere (AC-9)', async () => {
    const run = async (input: string, args: string[] = []) => {
      const child = spawn(process.execPath, ['dist/reset-owner-password.js', ...args], { cwd: api, env });
      let output = '';
      child.stdout.on('data', (chunk) => (output += String(chunk)));
      child.stderr.on('data', (chunk) => (output += String(chunk)));
      child.stdin.end(input);
      const [code] = await once(child, 'close');
      return { code: code as number, output };
    };
    expect(await run('short\n')).toMatchObject({ code: 1, output: expect.stringContaining('at least 12') });
    expect(await run(`${NEXT_PASSWORD}\n`, ['--email', 'x@y.example'])).toMatchObject({ code: 1 });
    expect(await t.db.select().from(schema.userSessions)).toHaveLength(1);

    expect((await run(`${NEXT_PASSWORD}\n`)).code).toBe(0);
    expect(await t.db.select().from(schema.userSessions)).toHaveLength(0);
    const audits = await t.db.select().from(schema.auditLog).where(eq(schema.auditLog.action, 'owner.password_reset'));
    expect(audits).toHaveLength(1);
    expect((await post('auth/sign-in', { email: EMAIL, password: PASSWORD })).status).toBe(401);
    expect((await post('auth/sign-in', { email: EMAIL, password: NEXT_PASSWORD })).status).toBe(200);
  });

  it('logs and audits nothing private, and warns about plain HTTP (AC-10, AC-13)', async () => {
    const signedIn = await post('auth/sign-in', { email: EMAIL, password: NEXT_PASSWORD });
    const cookie = signedIn.headers.getSetCookie()[0]!.split(';')[0]!;
    const headers = { cookie };
    const { branches } = branchesResponseSchema.parse(await (await fetch(`${base}/branches`, { headers })).json());
    const cashier = { id: newId(userIdSchema), name: 'Bola Secretname', pin: '260713', branchIds: [branches[0]!.id] };
    expect((await post('staff', cashier, cookie)).status).toBe(201);
    expect((await post('staff', { ...cashier, pin: '111111' }, cookie)).status).toBe(400);
    // A body that is not even JSON is refused without being quoted.
    await fetch(`${base}/auth/sign-in`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: `{"password":"${NEXT_PASSWORD}"`,
    });
    const staff = await (await fetch(`${base}/staff`, { headers })).text();
    expect(staffResponseSchema.parse(JSON.parse(staff)).staff).toHaveLength(2);
    await wait(200);

    expect(logs).toContain('http.plain');
    expect(logs).toContain('auth.sign_in_failed');
    const audits = JSON.stringify(await t.db.select().from(schema.auditLog));
    const secrets = [CODE, PASSWORD, NEXT_PASSWORD, PIN, '260713', '111111', EMAIL, 'Secretname', 'Secret Road'];
    for (const secret of [...secrets, '$scrypt$', cookie]) {
      expect(logs).not.toContain(secret);
      expect(audits).not.toContain(secret);
    }
    for (const secret of ['$scrypt$', '260713', PIN, EMAIL]) expect(staff).not.toContain(secret);
  });
});
