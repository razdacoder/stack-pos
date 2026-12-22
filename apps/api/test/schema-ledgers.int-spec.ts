// Spec 0003 slice 2: ledgers and their caches, the open shift guard, modifier and discount snapshots, sync receipts.
import { inject } from 'vitest';
import {
  customerIdSchema,
  money,
  newId,
  nonNegativeMoney,
  orderItemIdSchema,
  shiftIdSchema,
  syncEventIdSchema,
  type DiscountId,
  type ModifierId,
  type TillId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq } from 'drizzle-orm';
import {
  openTestDb,
  pgError,
  seedBusiness,
  seedOrder,
  seedPayment,
  seedProduct,
  seedShop,
  type Shop,
  type TestDb,
} from './support/seed.js';
import { freshMigratedDatabase, query } from './support/test-database.js';

describe('core schema, slice 2', () => {
  let url: string;
  let t: TestDb;
  let shop: Shop;

  beforeAll(async () => {
    url = await freshMigratedDatabase(inject('testDatabase'), 'ledgers');
    t = openTestDb(url);
    await seedBusiness(t.db);
    shop = await seedShop(t.db);
  });
  afterAll(async () => t?.close());

  /** A sale line for `variantId` on a fresh order, for movements that need a cause. */
  async function seedLine(variantId: string) {
    const orderId = await seedOrder(t.db, shop);
    const id = newId(orderItemIdSchema);
    await query(
      url,
      `INSERT INTO order_items (id, order_id, line_no, variant_id, product_name, unit, unit_price, quantity_milli,
         line_subtotal, line_discount, line_tax, line_total)
       VALUES ($1, $2, 1, $3, 'Item', 'each', 100, 1000, 100, 0, 0, 100)`,
      [id, orderId, variantId],
    );
    return { orderId, orderItemId: id };
  }

  describe('stock ledger (AC-12)', () => {
    const move = (variantId: string, delta: number, reason: string, orderItemId: string | null = null) =>
      query(
        url,
        `INSERT INTO stock_movements (branch_id, variant_id, delta_milli, reason, order_item_id, occurred_at)
         VALUES ($1, $2, $3, $4, $5, now())`,
        [shop.branchId, variantId, delta, reason, orderItemId],
      );
    const level = async (variantId: string) => {
      const { rows } = await query<{ on_hand: string; sum: string }>(
        url,
        `SELECT l.on_hand_milli::text AS on_hand,
                (SELECT sum(delta_milli) FROM stock_movements m WHERE m.branch_id = l.branch_id AND m.variant_id = l.variant_id)::text AS sum
           FROM stock_levels l WHERE l.branch_id = $1 AND l.variant_id = $2`,
        [shop.branchId, variantId],
      );
      return rows[0];
    };

    it('creates the level on the first movement and keeps it equal to the ledger, below zero included', async () => {
      const { variantId } = await seedProduct(t.db);
      expect(await level(variantId)).toBeUndefined();
      await move(variantId, -3000, 'sale');
      expect(await level(variantId)).toEqual({ on_hand: '-3000', sum: '-3000' });
      await move(variantId, 1000, 'return');
      await move(variantId, 5500, 'received');
      expect(await level(variantId)).toEqual({ on_hand: '3500', sum: '3500' });
    });

    it('adds up concurrent movements', async () => {
      const { variantId } = await seedProduct(t.db);
      await Promise.all(Array.from({ length: 15 }, (_, i) => move(variantId, (i + 1) * 100, 'received')));
      expect(await level(variantId)).toEqual({ on_hand: '12000', sum: '12000' });
    });

    it('rejects a second movement for the same line, variant and reason', async () => {
      const { variantId } = await seedProduct(t.db);
      const { orderItemId } = await seedLine(variantId);
      await move(variantId, -1000, 'sale', orderItemId);
      expect((await pgError(move(variantId, -1000, 'sale', orderItemId))).code).toBe('23505');
      await move(variantId, 1000, 'return', orderItemId);
    });

    it('rejects updating or deleting a movement', async () => {
      const { variantId } = await seedProduct(t.db);
      await move(variantId, 1000, 'received');
      for (const statement of ['UPDATE stock_movements SET delta_milli = 1', 'DELETE FROM stock_movements']) {
        expect((await pgError(query(url, statement))).message).toMatch(/^stackpos: append_only/);
      }
    });
  });

  describe('store credit ledger (AC-12)', () => {
    const seedCustomer = async () => {
      const id = newId(customerIdSchema);
      await t.db.insert(schema.customers).values({ id, name: 'Chioma' });
      return id;
    };
    const credit = (customerId: string, amount: number, reason: string, paymentId: string | null = null) =>
      query(
        url,
        `INSERT INTO store_credit_entries (customer_id, amount, reason, payment_id, occurred_at)
         VALUES ($1, $2, $3, $4, now())`,
        [customerId, amount, reason, paymentId],
      );
    const balance = async (customerId: string) => {
      const { rows } = await query<{ balance: string; sum: string }>(
        url,
        `SELECT credit_balance::text AS balance,
                (SELECT coalesce(sum(amount), 0) FROM store_credit_entries e WHERE e.customer_id = c.id)::text AS sum
           FROM customers c WHERE c.id = $1`,
        [customerId],
      );
      return rows[0];
    };

    it('keeps credit_balance equal to the ledger, concurrent entries included', async () => {
      const customerId = await seedCustomer();
      await credit(customerId, 5000, 'issued');
      await credit(customerId, -1500, 'spent');
      expect(await balance(customerId)).toEqual({ balance: '3500', sum: '3500' });
      await Promise.all(Array.from({ length: 10 }, () => credit(customerId, 100, 'adjusted')));
      expect(await balance(customerId)).toEqual({ balance: '4500', sum: '4500' });
    });

    it('rejects a second entry for the same payment and reason', async () => {
      const customerId = await seedCustomer();
      const orderId = await seedOrder(t.db, shop);
      const paymentId = await seedPayment(t.db, orderId, 300);
      await credit(customerId, -300, 'spent', paymentId);
      expect((await pgError(credit(customerId, -300, 'spent', paymentId))).code).toBe('23505');
    });

    it('rejects updating a credit entry', async () => {
      const customerId = await seedCustomer();
      await credit(customerId, 100, 'issued');
      expect((await pgError(query(url, 'UPDATE store_credit_entries SET amount = 1'))).message).toMatch(
        /^stackpos: append_only/,
      );
    });
  });

  describe('shifts (AC-10)', () => {
    const open = (tillId: TillId) =>
      t.db.insert(schema.shifts).values({
        id: newId(shiftIdSchema),
        tillId,
        branchId: shop.branchId,
        userId: shop.userId,
        openingFloat: nonNegativeMoney(5000),
        openedAt: new Date(),
      });

    it('allows one open shift per till', async () => {
      const other = await seedShop(t.db);
      await open(other.tillId);
      expect((await pgError(open(other.tillId))).code).toBe('23505');
      await query(url, 'UPDATE shifts SET closed_at = now(), counted_cash = 5000 WHERE till_id = $1', [other.tillId]);
      await open(other.tillId);
    });

    it('rejects updating a cash movement', async () => {
      const other = await seedShop(t.db);
      await open(other.tillId);
      await query(
        url,
        `INSERT INTO cash_movements (shift_id, amount, reason, user_id, occurred_at)
         SELECT id, -2000, 'supplier', $2, now() FROM shifts WHERE till_id = $1`,
        [other.tillId, other.userId],
      );
      expect((await pgError(query(url, 'UPDATE cash_movements SET amount = 1'))).message).toMatch(
        /^stackpos: append_only/,
      );
    });
  });

  describe('modifier and discount snapshots (AC-5)', () => {
    it('leaves stored modifiers and discounts unchanged when the catalog changes', async () => {
      const { variantId } = await seedProduct(t.db);
      const { orderId, orderItemId } = await seedLine(variantId);
      const group = (
        await query<{ id: string }>(url, `INSERT INTO modifier_groups (name) VALUES ('Extras') RETURNING id`)
      ).rows[0]!.id;
      const modifier = (
        await query<{ id: ModifierId }>(
          url,
          `INSERT INTO modifiers (group_id, name, price) VALUES ($1, 'Pepper', 50) RETURNING id`,
          [group],
        )
      ).rows[0]!.id;
      const discount = (
        await query<{ id: DiscountId }>(
          url,
          `INSERT INTO discounts (name, kind, value, scope) VALUES ('Staff', 'percent', 1000, 'order') RETURNING id`,
        )
      ).rows[0]!.id;
      await t.db.insert(schema.orderItemModifiers).values({
        orderItemId,
        modifierId: modifier,
        groupName: 'Extras',
        name: 'Pepper',
        unitPrice: nonNegativeMoney(50),
        amount: money(50),
      });
      await t.db.insert(schema.orderDiscounts).values({
        orderId,
        discountId: discount,
        name: 'Staff',
        kind: 'percent',
        value: 1000,
        amount: money(15),
      });
      const snapshot = async () => ({
        modifiers: await t.db
          .select()
          .from(schema.orderItemModifiers)
          .where(eq(schema.orderItemModifiers.orderItemId, orderItemId)),
        discounts: await t.db.select().from(schema.orderDiscounts).where(eq(schema.orderDiscounts.orderId, orderId)),
      });
      const before = await snapshot();
      await query(url, `UPDATE modifier_groups SET name = 'Toppings', archived_at = now() WHERE id = $1`, [group]);
      await query(url, `UPDATE modifiers SET name = 'Chilli', price = 80, archived_at = now() WHERE id = $1`, [
        modifier,
      ]);
      await query(url, `UPDATE discounts SET name = 'Family', value = 2000, archived_at = now() WHERE id = $1`, [
        discount,
      ]);
      expect(await snapshot()).toEqual(before);
    });
  });

  describe('sync receipts', () => {
    it('rejects a repeated event ID and an event ID that is not v7', async () => {
      const eventId = newId(syncEventIdSchema);
      const receipt = (id: string) =>
        query(
          url,
          `INSERT INTO sync_receipts (event_id, till_id, event_type, outcome) VALUES ($1, $2, 'order', 'applied')`,
          [id, shop.tillId],
        );
      await receipt(eventId);
      expect((await pgError(receipt(eventId))).code).toBe('23505');
      expect((await pgError(receipt('01890a5d-ac96-474b-bcce-b302099a8057'))).message).toContain(
        'sync_receipts_event_id_v7_check',
      );
    });
  });
});
