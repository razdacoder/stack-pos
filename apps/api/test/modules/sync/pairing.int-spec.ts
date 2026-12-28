// Spec 0008: adding, pairing and switching off tills. covers: AC-1, AC-2, AC-4, AC-5, AC-22, AC-23, AC-26.
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  branchesResponseSchema,
  newId,
  pairingCodeResponseSchema,
  pairTillResponseSchema,
  tillIdSchema,
  tillsResponseSchema,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, eq, sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { bootApp, testEnv } from '../../support/app.js';
import { addTill, errorOf, FakeTill, newToken, pairRequest } from './fake-till.js';
import { openTestDb, seedBusiness, seedShop, type Shop, type TestDb } from '../../support/seed.js';
import { freshMigratedDatabase } from '../../support/test-database.js';
import { asOwner, someoneAs } from '../../support/sign-in.js';

describe('tills and pairing', () => {
  let app: NestFastifyApplication;
  let t: TestDb;
  let shop: Shop;

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'pairing');
    t = openTestDb(url, 5);
    await seedBusiness(t.db, 'retail');
    shop = await seedShop(t.db);
    await t.db.update(schema.roles).set({ permissions: ['orders.process'] });
    app = await bootApp(testEnv({ DATABASE_URL: url }));
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  const post = (path: string) => asOwner(app, { method: 'POST', url: `/api/v1/tills/${path}` });
  const list = async () => {
    const res = await asOwner(app, { method: 'GET', url: '/api/v1/tills' });
    return tillsResponseSchema.parse(res.json()).tills;
  };
  const viewOf = async (id: string) => (await list()).find((till) => till.id === id);

  it('adds tills with the next free code, also when two are added at once (AC-1)', async () => {
    const first = await addTill(app, shop.branchId);
    expect(first.till).toMatchObject({ code: 'T01', state: 'waiting', parkedCount: 0, pairedAt: null });
    expect(first.pairingCode).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    const minutes = (Date.parse(first.expiresAt) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15);
    const both = await Promise.all([addTill(app, shop.branchId), addTill(app, shop.branchId)]);
    expect(both.map((b) => b.till.code).toSorted()).toEqual(['T02', 'T03']);
    const stored = JSON.stringify(await t.db.select().from(schema.tillPairingCodes));
    expect(stored).not.toContain(first.pairingCode.replace('-', ''));
  });

  it('counts on from the highest T number, past a code somebody named by hand (AC-1)', async () => {
    const named = (code: string) => ({ id: newId(tillIdSchema), branchId: shop.branchId, code, name: code });
    await t.db.insert(schema.tills).values([named('FRONT'), named('T41')]);
    const both = await Promise.all([addTill(app, shop.branchId), addTill(app, shop.branchId)]);
    expect(both.map((b) => b.till.code).toSorted()).toEqual(['T42', 'T43']);
  });

  it('refuses a branch that does not exist, and a till that does not exist', async () => {
    const res = await asOwner(app, { method: 'POST', url: '/api/v1/tills', payload: { name: 'X', branchId: 'nope' } });
    expect([res.statusCode, errorOf(res).code]).toEqual([422, 'branch_unknown']);
    for (const path of ['nope/revoke', `${newId(tillIdSchema)}/pairing-code`]) {
      expect((await post(path)).statusCode).toBe(404);
    }
  });

  it('gives wrong, expired, used and cancelled codes the same answer (AC-2)', async () => {
    const expired = await addTill(app, shop.branchId);
    await t.db
      .update(schema.tillPairingCodes)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.tillPairingCodes.tillId, tillIdSchema.parse(expired.till.id)));
    expect((await viewOf(expired.till.id))?.state).toBe('code_expired');
    const cancelled = await addTill(app, shop.branchId);
    const renewed = pairingCodeResponseSchema.parse((await post(`${cancelled.till.id}/pairing-code`)).json());
    const used = await addTill(app, shop.branchId);
    expect((await pairRequest(app, { code: used.pairingCode, token: newToken() })).statusCode).toBe(200);

    const answers = [];
    for (const code of ['ZZZZ-ZZZZ', 'short', expired.pairingCode, cancelled.pairingCode, used.pairingCode]) {
      const res = await pairRequest(app, { code, token: newToken() });
      answers.push([res.statusCode, res.body]);
    }
    expect(new Set(answers.map(String)).size).toBe(1);
    expect(answers[0]?.[0]).toBe(422);
    // The new code works, typed carelessly.
    const typed = ` ${renewed.pairingCode.toLowerCase().replace('-', ' ')}`;
    expect((await pairRequest(app, { code: typed, token: newToken() })).statusCode).toBe(200);
  });

  it('answers a repeated request the same, keeps only the token hash, and pairs a till once (AC-2)', async () => {
    const { till, pairingCode } = await addTill(app, shop.branchId);
    const token = newToken();
    const [a, b] = await Promise.all([1, 2].map(() => pairRequest(app, { code: pairingCode, token })));
    for (const res of [a!, b!]) {
      expect(res.statusCode).toBe(200);
      expect(pairTillResponseSchema.parse(res.json())).toMatchObject({ tillId: till.id, tillCode: till.code });
    }
    const [row] = await t.db
      .select()
      .from(schema.tills)
      .where(eq(schema.tills.id, tillIdSchema.parse(till.id)));
    expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.pairedAt).not.toBeNull();
    const again = await post(`${till.id}/pairing-code`);
    expect([again.statusCode, errorOf(again).code]).toEqual([409, 'till_already_paired']);
  });

  it('stops the 11th try in a minute from one address (AC-2)', async () => {
    const codes = [];
    for (let i = 0; i < 11; i += 1) {
      codes.push((await pairRequest(app, { code: 'ZZZZ-ZZZZ', token: newToken() }, '10.9.9.9')).statusCode);
    }
    expect(codes).toEqual([...Array.from({ length: 10 }, () => 422), 429]);
    expect((await pairRequest(app, { code: 'ZZZZ-ZZZZ', token: newToken() }, '10.9.9.8')).statusCode).toBe(422);
  });

  it('lets in known tills only, and a revoked one not even once more (AC-4)', async () => {
    const till = await FakeTill.pair(app, shop.branchId, shop.userId);
    for (const token of ['', newToken()]) {
      const res = await till.post('sync/pull', {}, token);
      expect([res.statusCode, errorOf(res).code]).toEqual([401, 'till_unknown']);
    }
    expect((await post(`${till.id}/recovery`)).statusCode).toBe(409);
    expect((await post(`${till.id}/revoke`)).json()).toMatchObject({ state: 'revoked' });
    const res = await till.sendPull();
    expect([res.statusCode, errorOf(res).code]).toEqual([403, 'till_revoked']);
    const { events } = till.sale();
    expect((await till.sendPush(events)).statusCode).toBe(403);

    // A recovery window lets it send, and nothing else (AC-22).
    expect((await post(`${till.id}/recovery`)).statusCode).toBe(200);
    expect((await viewOf(till.id))?.state).toBe('upload_allowed');
    expect(await till.outcomes(events)).toEqual(['applied', 'applied', 'applied']);
    expect((await till.sendPull()).statusCode).toBe(403);
  });

  it('checks the protocol after the token (AC-5)', async () => {
    const till = await FakeTill.pair(app, shop.branchId, shop.userId);
    till.protocolVersion += 1;
    const newer = await till.sendPull();
    expect([newer.statusCode, errorOf(newer).code]).toEqual([409, 'server_behind']);
    till.protocolVersion = 0;
    expect((await till.sendPull()).statusCode).toBe(400);
  });

  it('keeps what a till says about itself, also when it refuses the request (AC-26)', async () => {
    const till = await FakeTill.pair(app, shop.branchId, shop.userId);
    till.unsent = 2;
    till.protocolVersion += 1;
    expect((await till.sendPull()).statusCode).toBe(409);
    expect(await viewOf(till.id)).toMatchObject({ unsentCount: 2 });

    till.protocolVersion -= 1;
    await post(`${till.id}/revoke`);
    till.unsent = 3;
    expect((await till.sendPush(till.sale().events)).statusCode).toBe(403);
    expect(await viewOf(till.id)).toMatchObject({ state: 'revoked', unsentCount: 3 });

    // Its unsent sales are the new till's to report from here on.
    const previous = { tillId: till.id, code: till.code, name: 'Front', branchId: till.branchId, token: till.token };
    await FakeTill.pair(app, shop.branchId, shop.userId, [previous]);
    expect(await viewOf(till.id)).toMatchObject({ state: 'replaced', unsentCount: 0, oldestUnsentAt: null });
  });

  it('dates contact by its own clock, however wrong the till’s is (AC-25, AC-26)', async () => {
    const till = await FakeTill.pair(app, shop.branchId, shop.userId);
    till.clockAheadMs = 3_600_000;
    const before = Date.now();
    await till.push(till.sale().events);
    await till.pull();
    const view = await viewOf(till.id);
    for (const at of [view?.lastSeenAt, view?.lastPushAt, view?.lastPullAt]) {
      expect(Math.abs(Date.parse(at!) - before)).toBeLessThan(60_000);
    }
    expect(view?.clockDriftMs).toBe(3_600_000);
  });

  it('audits switching a till off once, with where the request came from (AC-22)', async () => {
    const { till } = await addTill(app, shop.branchId);
    for (let i = 0; i < 2; i += 1) expect((await post(`${till.id}/revoke`)).statusCode).toBe(200);
    const rows = await t.db
      .select()
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.action, 'till.revoked'), sql`${schema.auditLog.entityId} = ${till.id}`));
    const owner = await someoneAs(app, 'owner');
    expect(rows).toMatchObject([{ tillId: till.id, actorUserId: owner, ip: '127.0.0.1' }]);
    expect(rows[0]?.requestId).toBeTruthy();
  });

  it('gives a machine that is paired again a new code, and takes its old sales (AC-23)', async () => {
    const old = await FakeTill.pair(app, shop.branchId, shop.userId);
    const open = old.rows([{ unitPrice: 500 }]);
    await old.push([old.saved(open)]);
    const unsent = old.sale();
    const previous = { tillId: old.id, code: old.code, name: 'Front', branchId: old.branchId, token: old.token };
    const next = await FakeTill.pair(app, shop.branchId, shop.userId, [previous]);
    expect(next.code).not.toBe(old.code);
    expect(await viewOf(old.id)).toMatchObject({ state: 'replaced', replacedByCode: next.code });

    const reply = await next.push(unsent.events, { tillId: old.id });
    expect(reply.results.map((r) => r.outcome)).toEqual(['applied', 'applied', 'applied']);
    const [sold] = await t.db.select().from(schema.orders).where(eq(schema.orders.id, unsent.id));
    expect(sold).toMatchObject({ tillId: old.id, heldByTillId: next.id });
    const [held] = await t.db.select().from(schema.orders).where(eq(schema.orders.id, open.order.id));
    expect(held?.heldByTillId).toBe(next.id);
    // Nobody else may speak for it.
    const other = await FakeTill.pair(app, shop.branchId, shop.userId);
    const res = await other.sendPush(unsent.events, { tillId: old.id });
    expect([res.statusCode, errorOf(res).code]).toEqual([403, 'till_mismatch']);
  });

  it('brings back a till the server forgot, under a code nobody else has (AC-23)', async () => {
    const [taken] = await list();
    const forgotten = {
      tillId: newId(tillIdSchema),
      code: taken!.code,
      name: 'Lost',
      branchId: shop.branchId,
      token: newToken(),
    };
    const next = await FakeTill.pair(app, shop.branchId, shop.userId, [forgotten]);
    expect(await viewOf(forgotten.tillId)).toMatchObject({ code: `${taken!.code}R`, replacedByCode: next.code });
    const sale = next.sale();
    expect(await next.outcomes(sale.events, { tillId: forgotten.tillId })).toEqual(['applied', 'applied', 'applied']);
  });

  it('takes over a till that a restore put back to before it was paired (AC-21, AC-23)', async () => {
    const { till: row } = await addTill(app, shop.branchId);
    const tillId = tillIdSchema.parse(row.id);
    const previous = { tillId, code: row.code, name: 'Front', branchId: shop.branchId, token: newToken() };
    const next = await FakeTill.pair(app, shop.branchId, shop.userId, [previous]);
    expect(await viewOf(row.id)).toMatchObject({ code: row.code, state: 'replaced', replacedByCode: next.code });
    const sale = next.sale();
    expect(await next.outcomes(sale.events, { tillId })).toEqual(['applied', 'applied', 'applied']);
  });

  it('never takes a till that another machine paired since (AC-23)', async () => {
    const owner = await FakeTill.pair(app, shop.branchId, shop.userId);
    const claim = { tillId: owner.id, code: owner.code, name: 'Front', branchId: owner.branchId, token: newToken() };
    const next = await FakeTill.pair(app, shop.branchId, shop.userId, [claim]);
    expect(await viewOf(owner.id)).toMatchObject({ state: 'active', replacedByCode: null });
    const res = await next.sendPush(next.sale().events, { tillId: owner.id });
    expect([res.statusCode, errorOf(res).code]).toEqual([403, 'till_mismatch']);
    expect(await owner.outcomes(owner.sale().events)).toEqual(['applied', 'applied', 'applied']);
  });

  it('lists branches that are not archived', async () => {
    const res = await asOwner(app, { method: 'GET', url: '/api/v1/branches' });
    expect(branchesResponseSchema.parse(res.json()).branches).toMatchObject([{ id: shop.branchId, name: 'Main' }]);
  });
});
