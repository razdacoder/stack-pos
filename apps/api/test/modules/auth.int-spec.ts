// Spec 0009: signing in, sessions and who may use which route. covers: AC-5 to AC-8, AC-10.
import { PasswordHasher } from '@nestjs/authentication';
import { PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer } from '@nestjs/core';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { errorResponseSchema, meResponseSchema, type UserId } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq, sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { ACCESS_METADATA, type Access } from '../../src/auth/access.js';
import { buildOpenApiDocument } from '../../src/bootstrap.js';
import { bootApp, testEnv } from '../support/app.js';
import { openTestDb, seedBusiness, type TestDb } from '../support/seed.js';
import { asOwner, sessionCookie, someoneAs } from '../support/sign-in.js';
import { freshMigratedDatabase } from '../support/test-database.js';

/** Every route anyone may call. Add one here only when a stranger really needs it. */
const PUBLIC_ROUTES = [
  'AuthController.signIn',
  'AuthController.signOut',
  'BrandingController.get',
  'HealthController.healthz',
  'HealthController.readyz',
  'PairingController.pair',
  'SetupController.checkCode',
  'SetupController.create',
  'SetupController.status',
];
const EMAIL = 'ada@shop.example';
const PASSWORD = 'four quiet blue kites';

const codeOf = (res: { json(): unknown }) => errorResponseSchema.parse(res.json()).error.code;

describe('dashboard sign in', () => {
  let t: TestDb;
  let url: string;
  let app: NestFastifyApplication;
  let owner: UserId;
  let address = 0;

  /** Each try comes from its own address unless given one, so only the tests about limits meet them. */
  const signIn = (email: string, password: string, remoteAddress = `10.9.0.${(address += 1)}`, headers = {}) =>
    app.inject({
      method: 'POST',
      url: '/api/v1/auth/sign-in',
      remoteAddress,
      headers,
      payload: { email, password },
    });
  const me = (cookie: string, on = app) => on.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { cookie } });
  const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers['set-cookie']).split(';')[0]!;

  beforeAll(async () => {
    url = await freshMigratedDatabase(inject('testDatabase'), 'auth');
    t = openTestDb(url, 4);
    await seedBusiness(t.db, 'retail');
    await t.db.insert(schema.moduleSettings).values([
      { module: 'laundry', enabled: true },
      { module: 'restaurant', enabled: true },
    ]);
    app = await bootApp(testEnv({ DATABASE_URL: url }));
    owner = await someoneAs(app, 'owner');
    const passwordHash = await app.get(PasswordHasher, { strict: false }).hash(PASSWORD);
    await t.db.update(schema.users).set({ email: EMAIL, passwordHash }).where(eq(schema.users.id, owner));
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  it('signs in whatever the case of the email, and says who and what they may do (AC-5)', async () => {
    const res = await signIn(' Ada@Shop.Example ', PASSWORD);
    expect(res.statusCode).toBe(200);
    const { user } = meResponseSchema.parse(res.json());
    expect(user).toMatchObject({ id: owner, roleKey: 'owner' });
    expect(user.permissions).toEqual(expect.arrayContaining(['catalog.manage', 'orders.view', 'staff.manage']));
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/^sid=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//i);
    expect(cookie).not.toMatch(/Secure/i);
    expect(meResponseSchema.parse((await me(cookieOf(res))).json()).user).toEqual(user);

    const [row] = await t.db.select().from(schema.userSessions).where(eq(schema.userSessions.userId, owner));
    expect(cookie).not.toContain(row!.id);
  });

  it('answers a wrong password, an unknown email, no password and an archived person alike (AC-5)', async () => {
    const someone = await someoneAs(app, 'nopassword');
    await t.db.update(schema.users).set({ email: 'none@shop.example' }).where(eq(schema.users.id, someone));
    const gone = await someoneAs(app, 'gone');
    const passwordHash = await app.get(PasswordHasher, { strict: false }).hash(PASSWORD);
    await t.db
      .update(schema.users)
      .set({ email: 'gone@shop.example', passwordHash, archivedAt: new Date() })
      .where(eq(schema.users.id, gone));
    const answers = [
      await signIn(EMAIL, 'not the password'),
      await signIn('nobody@shop.example', PASSWORD),
      await signIn('none@shop.example', PASSWORD),
      await signIn('gone@shop.example', PASSWORD),
    ];
    expect(answers.map((res) => res.statusCode)).toEqual([401, 401, 401, 401]);
    expect(new Set(answers.map((res) => res.body)).size).toBe(1);
    expect(codeOf(answers[0]!)).toBe('credentials_invalid');
    expect(answers.every((res) => res.headers['set-cookie'] === undefined)).toBe(true);
  });

  it('ends the session on the server when signing out (AC-5)', async () => {
    const cookie = cookieOf(await signIn(EMAIL, PASSWORD));
    const out = await app.inject({ method: 'POST', url: '/api/v1/auth/sign-out', headers: { cookie } });
    expect(out.statusCode).toBe(204);
    expect(String(out.headers['set-cookie'])).toMatch(/^sid=;/);
    const after = await me(cookie);
    expect([after.statusCode, codeOf(after)]).toEqual([401, 'not_signed_in']);
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/sign-out' })).statusCode).toBe(204);
  });

  it('keeps a session over a restart, and ends it after 12 idle hours or 7 days (AC-6)', async () => {
    const age = async (columns: { lastActiveAt?: Date; expiresAt?: Date }) => {
      const cookie = await sessionCookie(app, owner);
      const newest = sql`${schema.userSessions.id} = (SELECT id FROM user_sessions ORDER BY created_at DESC LIMIT 1)`;
      await t.db.update(schema.userSessions).set(columns).where(newest);
      return (await me(cookie)).statusCode;
    };
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
    expect(await age({ lastActiveAt: hoursAgo(11.9) })).toBe(200);
    expect(await age({ lastActiveAt: hoursAgo(12.1) })).toBe(401);
    expect(await age({ lastActiveAt: new Date(), expiresAt: hoursAgo(0.01) })).toBe(401);

    const cookie = await sessionCookie(app, owner);
    const [row] = await t.db
      .select()
      .from(schema.userSessions)
      .orderBy(sql`${schema.userSessions.createdAt} DESC`)
      .limit(1);
    expect(row!.expiresAt.getTime() - row!.createdAt.getTime()).toBe(7 * 24 * 3_600_000);
    const second = await bootApp(testEnv({ DATABASE_URL: url }));
    try {
      expect((await me(cookie, second)).statusCode).toBe(200);
    } finally {
      await second.close();
    }
  });

  it('starts the 12 idle hours again on every use, but never moves the 7 day end (AC-6)', async () => {
    const cookie = await sessionCookie(app, owner);
    const newest = () =>
      t.db
        .select()
        .from(schema.userSessions)
        .orderBy(sql`${schema.userSessions.createdAt} DESC`)
        .limit(1)
        .then(([row]) => row!);
    const { id, expiresAt } = await newest();
    const lastActiveAt = new Date(Date.now() - 11 * 3_600_000);
    await t.db.update(schema.userSessions).set({ lastActiveAt }).where(eq(schema.userSessions.id, id));
    expect((await me(cookie)).statusCode).toBe(200);
    await expect.poll(async () => Date.now() - (await newest()).lastActiveAt.getTime()).toBeLessThan(60_000);
    expect((await newest()).expiresAt).toEqual(expiresAt);
  });

  it('signs someone out the moment they are archived', async () => {
    const id = await someoneAs(app, 'leaver');
    const cookie = await sessionCookie(app, id);
    expect((await me(cookie)).statusCode).toBe(200);
    await t.db.update(schema.users).set({ archivedAt: new Date() }).where(eq(schema.users.id, id));
    expect((await me(cookie)).statusCode).toBe(401);
  });

  it('allows 10 tries a minute from one address, and 10 in 15 minutes for one email (AC-7)', async () => {
    const statuses = async (count: number, run: (n: number) => ReturnType<typeof signIn>) => {
      const seen: number[] = [];
      for (let n = 0; n < count; n += 1) seen.push((await run(n)).statusCode);
      return seen;
    };
    const tenThenRefused = [...Array.from({ length: 10 }, () => 401), 429];
    expect(await statuses(11, (n) => signIn(`a${n}@limits.example`, 'x', '10.8.0.1'))).toEqual(tenThenRefused);
    expect(await statuses(11, () => signIn('Same@Limits.example', 'x'))).toEqual(tenThenRefused);
    // Another email from another address is not held up.
    expect((await signIn(EMAIL, PASSWORD)).statusCode).toBe(200);
  });

  it('refuses a change sent by another site, and takes one from the dashboard (AC-10)', async () => {
    const evil = { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' };
    const refused = await signIn(EMAIL, PASSWORD, undefined, evil);
    expect([refused.statusCode, codeOf(refused)]).toEqual([403, 'forbidden']);
    const cookie = await sessionCookie(app, owner);
    const headers = { cookie, ...evil };
    const out = await app.inject({ method: 'POST', url: '/api/v1/auth/sign-out', headers });
    expect(out.statusCode).toBe(403);
    expect((await me(cookie)).statusCode).toBe(200);
    const dashboard = { origin: 'http://localhost:3100', 'sec-fetch-site': 'same-origin' };
    expect((await signIn(EMAIL, PASSWORD, undefined, dashboard)).statusCode).toBe(200);
    expect((await signIn(EMAIL, PASSWORD, undefined, { origin: 'http://localhost:3100' })).statusCode).toBe(200);
  });

  it('marks the cookie Secure when the shop is served over HTTPS (AC-10)', async () => {
    const secure = await bootApp(testEnv({ DATABASE_URL: url, PUBLIC_URL: 'https://shop.example' }));
    try {
      const res = await secure.inject({
        method: 'POST',
        url: '/api/v1/auth/sign-in',
        payload: { email: EMAIL, password: PASSWORD },
      });
      expect(String(res.headers['set-cookie'])).toMatch(/^__Host-sid=.*; Secure/i);
    } finally {
      await secure.close();
    }
  });

  describe('every route (AC-8)', () => {
    interface Handler {
      name: string;
      access: Access | undefined;
    }
    const handlers = () => {
      const found = new Map<string, Handler>();
      for (const module of app.get(ModulesContainer).values()) {
        for (const { metatype } of module.controllers.values()) {
          if (typeof metatype !== 'function') continue;
          const prototype = metatype.prototype as object;
          for (const key of Object.getOwnPropertyNames(prototype)) {
            if (key === 'constructor') continue;
            const method = Object.getOwnPropertyDescriptor(prototype, key)?.value as unknown;
            if (typeof method !== 'function' || Reflect.getMetadata(PATH_METADATA, method) === undefined) continue;
            const access = (Reflect.getMetadata(ACCESS_METADATA, method) ??
              Reflect.getMetadata(ACCESS_METADATA, metatype)) as Access | undefined;
            found.set(`${metatype.name}.${key}`, { name: `${metatype.name}.${key}`, access });
          }
        }
      }
      return [...found.values()];
    };

    it('says who may use it, and only the listed ones are public', () => {
      const all = handlers();
      expect(all.length).toBeGreaterThan(30);
      expect(all.filter((route) => !route.access).map((route) => route.name)).toEqual([]);
      const open = all.filter((route) => route.access?.kind === 'public').map((route) => route.name);
      expect(open.toSorted()).toEqual(PUBLIC_ROUTES);
    });

    it('refuses a stranger with 401, and a cashier with 403 where a permission is needed', async () => {
      const document = buildOpenApiDocument(app, testEnv({ DATABASE_URL: url }));
      const cashier = await sessionCookie(app, await someoneAs(app, 'cashier', ['orders.process']));
      const access = new Map(handlers().map((route) => [route.name.replace('.', '_'), route.access]));
      let checked = 0;
      for (const [path, methods] of Object.entries(document.paths)) {
        for (const [method, operation] of Object.entries(methods as Record<string, { operationId?: string }>)) {
          const id = operation.operationId?.replace(/_v1$/, '') ?? '';
          const needs = [...access].find(([name]) => id.startsWith(name))?.[1];
          expect(needs, `${method} ${path} (${id})`).toBeDefined();
          if (needs?.kind === 'public') continue;
          checked += 1;
          const target = {
            method: method.toUpperCase() as 'GET',
            url: path.replace(/\{\w+\}/g, 'x'),
          };
          const stranger = await app.inject(target);
          expect([path, stranger.statusCode, codeOf(stranger)]).toEqual([
            path,
            401,
            needs?.kind === 'till' ? 'till_unknown' : 'not_signed_in',
          ]);
          if (needs?.kind !== 'permission') continue;
          const refused = await app.inject({ ...target, headers: { cookie: cashier } });
          expect([path, refused.statusCode, codeOf(refused)]).toEqual([path, 403, 'permission_denied']);
        }
      }
      expect(checked).toBeGreaterThan(25);
    });

    it('takes no session on a till route', async () => {
      const res = await asOwner(app, { method: 'POST', url: '/api/v1/till/sync/pull', payload: {} });
      expect([res.statusCode, codeOf(res)]).toEqual([401, 'till_unknown']);
    });
  });
});
