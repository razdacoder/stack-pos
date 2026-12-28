// Spec 0008: what a till downloads. covers: AC-17, AC-18, AC-19, AC-21.
import { randomUUID } from 'node:crypto';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { newId, pulledTables, userIdSchema, type PulledTable } from '@stackpos/core';
import { pullColumns, schema } from '@stackpos/db';
import { eq, sql } from 'drizzle-orm';
import { inject } from 'vitest';
import { MAX_PULLS, PullService } from '../../../src/sync/pull.service.js';
import { bootApp, testEnv } from '../../support/app.js';
import { errorOf, FakeTill, parsePull, QUIET_TEST_TIMEOUT_MS, type Pulled } from './fake-till.js';
import { openTestDb, seedBusiness, seedProduct, seedShop, type Shop, type TestDb } from '../../support/seed.js';
import { freshMigratedDatabase } from '../../support/test-database.js';

const camel = (name: string) => name.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());

describe('sync pull', { timeout: QUIET_TEST_TIMEOUT_MS }, () => {
  let app: NestFastifyApplication;
  let t: TestDb;
  let shop: Shop;
  let away: Shop;
  let till: FakeTill;

  beforeAll(async () => {
    const url = await freshMigratedDatabase(inject('testDatabase'), 'pull');
    t = openTestDb(url);
    await seedBusiness(t.db, 'retail');
    shop = await seedShop(t.db);
    away = await seedShop(t.db);
    await t.db.update(schema.roles).set({ permissions: ['orders.process'] });
    await seedProduct(t.db);
    app = await bootApp(testEnv({ DATABASE_URL: url }));
    till = await FakeTill.pair(app, shop.branchId, shop.userId);
  });
  afterAll(async () => {
    await app?.close();
    await t?.close();
  });

  const idsOf = (pulled: Pulled, table: string) => pulled.rows(table).map((row) => row['id']);

  it('has a row contract for exactly the columns a till may receive', () => {
    expect(Object.keys(pulledTables).toSorted()).toEqual(Object.keys(pullColumns).toSorted());
    for (const [table, contract] of Object.entries(pulledTables)) {
      const columns = pullColumns[table as PulledTable].filter(
        (name) => !['created_at', 'updated_at', 'row_version'].includes(name),
      );
      const expected = [...columns.map(camel), ...(table === 'orders' ? ['tillCode'] : [])];
      expect([table, Object.keys(contract.shape).toSorted()]).toEqual([table, expected.toSorted()]);
    }
  });

  it('sends rows that fit their contracts, and then only what changed (AC-17, AC-18)', async () => {
    await t.db.insert(schema.customers).values({ name: 'Bola', phoneE164: '+2348012345678' });
    const { id, events } = till.sale([{ unitPrice: 1000 }]);
    await till.push(events);
    const full = parsePull(await till.sendPull({ epoch: 'another' }));
    expect(full.start.full).toBe(true);
    for (const line of full.lines) {
      if (line.type !== 'row') continue;
      const row = pulledTables[line.table as PulledTable].strict().safeParse(line.row);
      expect([line.table, row.error?.message]).toEqual([line.table, undefined]);
    }
    expect(full.rows('orders').find((row) => row['id'] === id)).toMatchObject({
      tillCode: till.code,
      status: 'completed',
    });
    await till.pullUntilQuiet();
    const [variant] = await t.db.select().from(schema.variants);
    await t.db.update(schema.variants).set({ name: 'Big' }).where(eq(schema.variants.id, variant!.id));
    const next = await till.pull();
    expect(next.start.full).toBe(false);
    expect(next.rows('variants')).toMatchObject([{ id: variant!.id, name: 'Big' }]);
    expect(next.rows('customers')).toEqual([]);
  });

  it('never leaks a secret, a staff email or another branch (AC-17)', async () => {
    // Adding the tills already made an owner.
    const [ownerRole] = await t.db.select().from(schema.roles).where(eq(schema.roles.key, 'owner'));
    const roleId = ownerRole!.id;
    const [boss, here, there] = [newId(userIdSchema), newId(userIdSchema), newId(userIdSchema)];
    const [cashier] = await t.db.select().from(schema.users).where(eq(schema.users.id, shop.userId));
    const secret = { email: 'x@secret.example', passwordHash: 'PWHASH' };
    await t.db.insert(schema.users).values([
      { id: boss, roleId, name: 'Boss', pinHash: 'PIN-boss', ...secret },
      { id: here, roleId: cashier!.roleId, name: 'Here', pinHash: 'PIN-here' },
      { id: there, roleId: cashier!.roleId, name: 'There', pinHash: 'PIN-there' },
    ]);
    const { userBranches } = schema;
    await t.db.insert(userBranches).values([
      { userId: here, branchId: shop.branchId },
      { userId: there, branchId: away.branchId },
    ]);
    await t.db
      .insert(schema.paymentProviders)
      .values({ key: 'pay', kind: 'gateway', name: 'Pay', secretsEnc: Buffer.from('ENC'), secretsKeyId: 'KEYID' });
    const far = await FakeTill.pair(app, away.branchId, shop.userId);
    const farSale = far.sale();
    await far.push(farSale.events);

    const res = await till.sendPull({ epoch: 'another' });
    for (const word of ['secret.example', 'PWHASH', 'PIN-there', 'KEYID', farSale.id]) {
      expect(res.body).not.toContain(word);
    }
    const pinOf = (pulled: Pulled, id: string) => pulled.rows('users').find((row) => row['id'] === id)?.['pinHash'];
    const pulled = parsePull(res);
    expect([boss, here, there].map((id) => pinOf(pulled, id))).toEqual(['PIN-boss', 'PIN-here', undefined]);

    await till.pullUntilQuiet();
    await t.db.insert(userBranches).values({ userId: there, branchId: shop.branchId });
    await t.db
      .update(userBranches)
      .set({ removedAt: new Date() })
      .where(sql`${userBranches.userId} = ${here} AND ${userBranches.branchId} = ${shop.branchId}`);
    const moved = await till.pull();
    expect([here, there].map((id) => pinOf(moved, id))).toEqual([undefined, 'PIN-there']);
    expect(idsOf(moved, 'users')).toHaveLength(2);
  });

  it('never misses a change that commits after a pull began (AC-18)', async () => {
    await till.pullUntilQuiet();
    const client = await t.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO customers (name) VALUES ('Late')`);
      expect((await till.pull()).rows('customers')).toEqual([]);
      await client.query('COMMIT');
    } finally {
      // Dropped, not reused: after a failed assertion its transaction is still open.
      client.release(true);
    }
    expect((await till.pull()).rows('customers')).toMatchObject([{ name: 'Late' }]);
  });

  it('sends orders that are open or closed in the last 30 days', async () => {
    const [old, recent] = [till.sale(), till.sale()];
    const open = till.rows([{ unitPrice: 5 }]);
    await till.push([...old.events, ...recent.events, till.saved(open)]);
    const age = `UPDATE orders SET completed_at = now() - $1::interval WHERE id = $2`;
    await t.pool.query(age, ['31 days', old.id]);
    await t.pool.query(age, ['29 days', recent.id]);
    const pulled = parsePull(await till.sendPull({ epoch: 'another' }));
    expect(idsOf(pulled, 'orders')).toEqual(expect.arrayContaining([recent.id, open.order.id]));
    expect(idsOf(pulled, 'orders')).not.toContain(old.id);
    expect(pulled.rows('payments').map((row) => row['orderId'])).not.toContain(old.id);
    // Asked for by name, it comes whole.
    const refreshed = await till.pull([old.id]);
    expect(idsOf(refreshed, 'orders')).toContain(old.id);
  });

  it('says what became of each order a till asks for (AC-19)', async () => {
    const sale = till.sale([{ unitPrice: 10 }, { unitPrice: 20 }]);
    const parked = till.rows([{ unitPrice: 5 }]);
    const { id } = parked.order;
    await till.push([...sale.events, till.saved(parked), till.event('order.edited', id, {})]);
    const far = await FakeTill.pair(app, away.branchId, shop.userId);
    const farSale = far.sale();
    await far.push(farSale.events);
    await till.pullUntilQuiet();
    const pulled = await till.pull([sale.id, id, farSale.id]);
    const states = pulled.lines.flatMap((line) => (line.type === 'order' ? [[line.orderId, line.state]] : []));
    expect(Object.fromEntries(states)).toEqual({ [sale.id]: 'sent', [id]: 'parked', [farSale.id]: 'missing' });
    expect(idsOf(pulled, 'orders')).toEqual([sale.id]);
    expect(pulled.rows('order_items')).toHaveLength(2);
    expect(pulled.rows('payments')).toHaveLength(1);
    const first = pulled.lines.findIndex((line) => line.type === 'row');
    expect(pulled.lines.findLastIndex((line) => line.type === 'order')).toBeLessThan(first);
  });

  it('refuses pushes from before a restore until the till has pulled again (AC-21)', async () => {
    const sale = till.sale();
    const epoch = randomUUID();
    await t.db.update(schema.business).set({ pullEpoch: epoch });
    const res = await till.sendPush(sale.events);
    expect([res.statusCode, errorOf(res).code]).toEqual([409, 'epoch_changed']);
    expect(errorOf(res).details).toEqual({ epoch });
    expect((await till.pull()).start).toMatchObject({ full: true, epoch });
    expect(await till.outcomes(sale.events)).toEqual(['applied', 'applied', 'applied']);
  });

  it('turns away the sixth pull at once, and frees a place when a till hangs up', async () => {
    const service = app.get(PullService);
    const [row] = await t.db.select().from(schema.tills).where(eq(schema.tills.id, till.id));
    const request = { envelope: till.envelope(), health: till.health(), refreshOrderIds: [] } as never;
    const streams = await Promise.all(Array.from({ length: MAX_PULLS }, () => service.pull(row!, request)));
    const busy = await till.sendPull();
    expect([busy.statusCode, errorOf(busy).code]).toEqual([503, 'pull_busy']);
    expect(busy.headers['retry-after']).toBe('5');
    await Promise.all(
      streams.map(
        (stream) =>
          new Promise((resolve) =>
            stream
              .once('close', resolve)
              .once('error', () => {})
              .destroy(),
          ),
      ),
    );
    expect((await till.sendPull()).statusCode).toBe(200);
    const { rows } = await t.pool.query(
      `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND state = 'idle in transaction'`,
    );
    expect(rows[0]).toEqual({ n: 0 });
  });

  it('shows on the dashboard how the till is doing (AC-26)', async () => {
    till.unsent = 3;
    await till.pull();
    const [view] = await t.db.select().from(schema.tills).where(eq(schema.tills.id, till.id));
    expect(view).toMatchObject({
      unsentCount: 3,
      appVersion: '0.0.1',
      os: 'linux',
      protocolVersion: 1,
      clockDriftMs: 12,
    });
    expect(view?.lastPullAt).not.toBeNull();
  });
});
