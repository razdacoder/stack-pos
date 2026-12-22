// Spec 0003: the smaller database rules (checks, partial unique indexes) and trigger edges the main suites skip.
import { inject } from 'vitest';
import { customerIdSchema, newId, paymentIdSchema } from '@stackpos/core';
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
  unique,
  type Shop,
  type TestDb,
} from './support/seed.js';
import { freshMigratedDatabase, query } from './support/test-database.js';

describe('core schema constraints', () => {
  let url: string;
  let t: TestDb;
  let shop: Shop;

  beforeAll(async () => {
    url = await freshMigratedDatabase(inject('testDatabase'), 'constraints');
    t = openTestDb(url);
    await seedBusiness(t.db);
    shop = await seedShop(t.db);
  });
  afterAll(async () => t?.close());

  /** The constraint a rejected statement named, or the error code when it named none. */
  async function rejection(statement: string, params: unknown[] = []): Promise<string> {
    const error = await pgError(query(url, statement, params));
    return /constraint "([^"]+)"/.exec(error.message)?.[1] ?? error.code;
  }

  describe('order line signs (AC-19)', () => {
    const columns = ['line_subtotal', 'line_discount', 'line_tax', 'line_total'] as const;
    const insertLine = (orderId: string, lineNo: number, quantity: number, amounts: Record<string, number>) =>
      query(
        url,
        `INSERT INTO order_items (order_id, line_no, product_name, unit, unit_price, quantity_milli,
           line_subtotal, line_discount, line_tax, line_total)
         VALUES ($1, $2, 'Item', 'each', 100, $3, $4, $5, $6, $7)`,
        [orderId, lineNo, quantity, amounts.line_subtotal, amounts.line_discount, amounts.line_tax, amounts.line_total],
      );

    it.each(columns)('rejects a sale line whose %s is negative', async (column) => {
      const orderId = await seedOrder(t.db, shop);
      const amounts = { line_subtotal: 100, line_discount: 0, line_tax: 0, line_total: 100, [column]: -5 };
      const error = await pgError(insertLine(orderId, 1, 1000, amounts));
      expect(error.message).toContain('order_items_sign_check');
    });

    it.each(columns)('rejects a return line whose %s is positive', async (column) => {
      const original = await seedOrder(t.db, shop);
      const orderId = await seedOrder(t.db, shop, { kind: 'return', originalOrderId: original });
      const amounts = { line_subtotal: -100, line_discount: 0, line_tax: 0, line_total: -100, [column]: 5 };
      const error = await pgError(insertLine(orderId, 1, -1000, amounts));
      expect(error.message).toContain('order_items_sign_check');
    });

    it('accepts zero in every amount column, on sale and return lines alike', async () => {
      const original = await seedOrder(t.db, shop);
      const zeros = { line_subtotal: 0, line_discount: 0, line_tax: 0, line_total: 0 };
      const sale = await insertLine(original, 1, 1000, zeros);
      const returnId = await seedOrder(t.db, shop, { kind: 'return', originalOrderId: original });
      const refund = await insertLine(returnId, 1, -1000, zeros);
      expect([sale.rowCount, refund.rowCount]).toEqual([1, 1]);
    });

    it('rejects a zero quantity and a negative unit price', async () => {
      const orderId = await seedOrder(t.db, shop);
      const zeros = { line_subtotal: 0, line_discount: 0, line_tax: 0, line_total: 0 };
      expect((await pgError(insertLine(orderId, 1, 0, zeros))).message).toContain(
        'order_items_quantity_milli_non_zero',
      );
      const negativePrice = await pgError(
        query(
          url,
          `INSERT INTO order_items (order_id, line_no, product_name, unit, unit_price, quantity_milli,
             line_subtotal, line_discount, line_tax, line_total)
           VALUES ($1, 2, 'Item', 'each', -1, 1000, 0, 0, 0, 0)`,
          [orderId],
        ),
      );
      expect(negativePrice.message).toContain('order_items_unit_price_non_negative');
    });
  });

  describe('orders', () => {
    it('rejects an invoice series without a number, and a number without a series', async () => {
      expect((await pgError(seedOrder(t.db, shop, { invoiceSeries: 'sale' }))).message).toContain(
        'orders_invoice_pair_check',
      );
      expect((await pgError(seedOrder(t.db, shop, { invoiceNo: 1 }))).message).toContain('orders_invoice_pair_check');
    });

    it('rejects a second order with the same invoice number in one branch and series, but not in another series', async () => {
      const other = await seedShop(t.db);
      await seedOrder(t.db, other, { invoiceSeries: 'sale', invoiceNo: 7 });
      const duplicate = await pgError(seedOrder(t.db, other, { invoiceSeries: 'sale', invoiceNo: 7 }));
      expect(duplicate.code).toBe('23505');
      expect(duplicate.message).toContain('orders_invoice_no_key');
      await seedOrder(t.db, other, { invoiceSeries: 'credit_note', invoiceNo: 7 });
    });

    it('rejects completing an order with an invoice number already used in its branch and series (AC-8)', async () => {
      const other = await seedShop(t.db);
      await seedOrder(t.db, other, { invoiceSeries: 'sale', invoiceNo: 41 });
      const open = await seedOrder(t.db, other);
      const duplicate = await pgError(
        query(url, `UPDATE orders SET invoice_series = 'sale', invoice_no = 41 WHERE id = $1`, [open]),
      );
      expect(duplicate.code).toBe('23505');
      expect(duplicate.message).toContain('orders_invoice_no_key');
    });

    it('allows any number of open orders with no invoice number in one branch (AC-8)', async () => {
      const other = await seedShop(t.db);
      await seedOrder(t.db, other);
      await seedOrder(t.db, other);
      const { rows } = await query<{ open: string }>(
        url,
        'SELECT count(*) AS open FROM orders WHERE branch_id = $1 AND invoice_no IS NULL',
        [other.branchId],
      );
      expect(rows[0]?.open).toBe('2');
    });

    it('rejects an order_seq below 1', async () => {
      expect((await pgError(seedOrder(t.db, shop, { orderSeq: 0 }))).message).toContain('orders_order_seq_check');
    });
  });

  describe('completing an order while a payment arrives (AC-20)', () => {
    const insertPayment = `INSERT INTO payments (id, order_id, method, amount, status, occurred_at)
      VALUES ($1, $2, 'cash', $3, 'succeeded', now())`;

    /** Polls until the backend with this pid is waiting on a lock. */
    async function waitUntilBlocked(pid: number): Promise<void> {
      for (let attempt = 0; attempt < 200; attempt += 1) {
        const { rows } = await t.pool.query<{ wait_event_type: string | null }>(
          'SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1',
          [pid],
        );
        if (rows[0]?.wait_event_type === 'Lock') return;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      throw new Error(`backend ${pid} never waited on a lock`);
    }

    it('commits both transactions with no deadlock, 10 times in a row', async () => {
      const raceShop = await seedShop(t.db);
      for (let round = 1; round <= 10; round += 1) {
        const orderId = await seedOrder(t.db, raceShop);
        const a = await t.pool.connect();
        const b = await t.pool.connect();
        try {
          await a.query('BEGIN');
          await a.query(insertPayment, [newId(paymentIdSchema), orderId, 100]);
          await b.query('BEGIN');
          const pidB = (await b.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
          // B's payment takes a key share lock on the order, then waits for A's paid_total lock.
          const paymentB = b.query(insertPayment, [newId(paymentIdSchema), orderId, 50]);
          await waitUntilBlocked(pidB);
          await a.query(`UPDATE orders SET invoice_series = 'sale', invoice_no = $2 WHERE id = $1`, [orderId, round]);
          await a.query('COMMIT');
          await paymentB;
          await b.query('COMMIT');
        } finally {
          await a.query('ROLLBACK').catch(() => undefined);
          await b.query('ROLLBACK').catch(() => undefined);
          a.release();
          b.release();
        }
        const [order] = await t.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
        expect(order).toMatchObject({ paidTotal: 150, invoiceSeries: 'sale', invoiceNo: round });
      }
      const duplicate = await pgError(seedOrder(t.db, raceShop, { invoiceSeries: 'sale', invoiceNo: 1 }));
      expect(duplicate.code).toBe('23505');
    });

    it('keeps the primary key and (till_id, order_seq) as the only full unique indexes on orders', async () => {
      const { rows } = await query<{ name: string }>(
        url,
        `SELECT i.indexrelid::regclass::text AS name
           FROM pg_index i
          WHERE i.indrelid = 'orders'::regclass AND i.indisunique AND i.indpred IS NULL AND i.indexprs IS NULL
          ORDER BY 1`,
      );
      expect(rows.map((r) => r.name)).toEqual(['orders_pkey', 'orders_till_id_order_seq_key']);
    });

    it('rejects a change to an order id, till_id or order_seq, and allows setting them to their own values', async () => {
      const orderId = await seedOrder(t.db, shop);
      const other = await seedShop(t.db);
      for (const change of [
        `UPDATE orders SET order_seq = order_seq + 100000 WHERE id = $1`,
        `UPDATE orders SET till_id = '${other.tillId}' WHERE id = $1`,
        `UPDATE orders SET id = uuidv7() WHERE id = $1`,
      ]) {
        expect((await pgError(query(url, change, [orderId]))).message).toContain('stackpos: order_key_immutable');
      }
      const same = await query(url, `UPDATE orders SET till_id = till_id, order_seq = order_seq WHERE id = $1`, [
        orderId,
      ]);
      expect(same.rowCount).toBe(1);
    });
  });

  describe('pull epoch (AC-6)', () => {
    it('gives the business a v7 pull_epoch', async () => {
      const { rows } = await query<{ version: number }>(
        url,
        'SELECT uuid_extract_version(pull_epoch) AS version FROM business',
      );
      expect(rows).toEqual([{ version: 7 }]);
    });
  });

  describe('business (AC-9)', () => {
    it.each([
      ['a lowercase currency code', `UPDATE business SET currency_code = 'ngn'`, 'business_currency_code_check'],
      ['a four letter currency code', `UPDATE business SET currency_code = 'NGNN'`, 'business_currency_code_check'],
      [
        'five minor unit digits',
        `UPDATE business SET currency_minor_unit_digits = 5`,
        'business_currency_minor_unit_digits_check',
      ],
      ['a second row by clearing singleton', `UPDATE business SET singleton = false`, 'business_singleton_check'],
    ])('rejects %s', async (_label, statement, constraint) => {
      expect(await rejection(statement)).toBe(constraint);
    });
  });

  describe('catalog rules', () => {
    it.each([
      [
        'a rate above 100%',
        `INSERT INTO tax_rates (name, rate_bp, inclusive) VALUES ('X', 10001, false)`,
        'tax_rates_rate_bp_check',
      ],
      [
        'a negative rate',
        `INSERT INTO tax_rates (name, rate_bp, inclusive) VALUES ('X', -1, false)`,
        'tax_rates_rate_bp_check',
      ],
      [
        'a zero discount',
        `INSERT INTO discounts (name, kind, value, scope) VALUES ('X', 'fixed', 0, 'line')`,
        'discounts_value_check',
      ],
      [
        'a percent discount above 100%',
        `INSERT INTO discounts (name, kind, value, scope) VALUES ('X', 'percent', 10001, 'line')`,
        'discounts_percent_value_check',
      ],
      [
        'a modifier group whose max is below its min',
        `INSERT INTO modifier_groups (name, min_select, max_select) VALUES ('X', 2, 1)`,
        'modifier_groups_max_select_check',
      ],
      [
        'a negative minimum selection',
        `INSERT INTO modifier_groups (name, min_select) VALUES ('X', -1)`,
        'modifier_groups_min_select_check',
      ],
    ])('rejects %s', async (_label, statement, constraint) => {
      expect(await rejection(statement)).toBe(constraint);
    });

    it('accepts the boundary rates 0 and 10000, and a fixed discount above 10000', async () => {
      const rates = await query(
        url,
        `INSERT INTO tax_rates (name, rate_bp, inclusive) VALUES ('Zero', 0, false), ('All', 10000, true)`,
      );
      const discount = await query(
        url,
        `INSERT INTO discounts (name, kind, value, scope) VALUES ('Big', 'fixed', 50000, 'order')`,
      );
      expect([rates.rowCount, discount.rowCount]).toEqual([2, 1]);
    });

    it('allows one live default variant per product, and a new default once the old one is archived', async () => {
      const { productId, variantId } = await seedProduct(t.db);
      const addDefault = () =>
        query(url, `INSERT INTO variants (product_id, price, is_default) VALUES ($1, 1, true)`, [productId]);
      expect((await pgError(addDefault())).message).toContain('variants_default_live_key');
      await query(url, 'UPDATE variants SET archived_at = now() WHERE id = $1', [variantId]);
      await addDefault();
    });

    it('rejects a negative variant price, cost price or branch price override', async () => {
      const { productId, variantId } = await seedProduct(t.db);
      expect(
        await rejection(`INSERT INTO variants (product_id, price, is_default) VALUES ($1, -1, false)`, [productId]),
      ).toBe('variants_price_non_negative');
      expect(
        await rejection(`INSERT INTO variants (product_id, price, cost_price, is_default) VALUES ($1, 1, -1, false)`, [
          productId,
        ]),
      ).toBe('variants_cost_price_non_negative');
      expect(
        await rejection(`INSERT INTO branch_variants (branch_id, variant_id, price_override) VALUES ($1, $2, -1)`, [
          shop.branchId,
          variantId,
        ]),
      ).toBe('branch_variants_price_override_non_negative');
    });

    it('keeps one module_settings row per module business wide and per branch', async () => {
      const module = unique('mod');
      const insert = (branchId: string | null) =>
        query(url, `INSERT INTO module_settings (module, branch_id, enabled) VALUES ($1, $2, true)`, [
          module,
          branchId,
        ]);
      await insert(null);
      expect((await pgError(insert(null))).message).toContain('module_settings_module_branch_id_key');
      await insert(shop.branchId);
      expect((await pgError(insert(shop.branchId))).message).toContain('module_settings_module_branch_id_key');
    });

    it('keeps branch and till codes unique forever, even when archived or revoked', async () => {
      const code = unique('BR');
      await query(url, `INSERT INTO branches (name, code, archived_at) VALUES ('Old', $1, now())`, [code]);
      expect(await rejection(`INSERT INTO branches (name, code) VALUES ('New', $1)`, [code])).toBe('branches_code_key');
      const till = unique('TL');
      await query(url, `INSERT INTO tills (branch_id, code, name, revoked_at) VALUES ($1, $2, 'Old', now())`, [
        shop.branchId,
        till,
      ]);
      expect(
        await rejection(`INSERT INTO tills (branch_id, code, name) VALUES ($1, $2, 'New')`, [shop.branchId, till]),
      ).toBe('tills_code_key');
    });
  });

  describe('money that must not be zero or negative', () => {
    it.each([
      [
        'a zero payment',
        `INSERT INTO payments (order_id, method, amount, status, occurred_at) VALUES ($1, 'cash', 0, 'succeeded', now())`,
        'payments_amount_non_zero',
      ],
      [
        'negative tendered cash',
        `INSERT INTO payments (order_id, method, amount, tendered, status, occurred_at) VALUES ($1, 'cash', 10, -1, 'succeeded', now())`,
        'payments_tendered_non_negative',
      ],
      [
        'negative change given',
        `INSERT INTO payments (order_id, method, amount, change_given, status, occurred_at) VALUES ($1, 'cash', 10, -1, 'succeeded', now())`,
        'payments_change_given_non_negative',
      ],
    ])('rejects %s', async (_label, statement, constraint) => {
      const orderId = await seedOrder(t.db, shop);
      expect(await rejection(statement, [orderId])).toBe(constraint);
    });

    it('rejects a zero stock movement, a zero credit entry and a zero cash movement', async () => {
      const { variantId } = await seedProduct(t.db);
      expect(
        await rejection(
          `INSERT INTO stock_movements (branch_id, variant_id, delta_milli, reason, occurred_at) VALUES ($1, $2, 0, 'adjusted', now())`,
          [shop.branchId, variantId],
        ),
      ).toBe('stock_movements_delta_milli_non_zero');
      const customerId = newId(customerIdSchema);
      await t.db.insert(schema.customers).values({ id: customerId });
      expect(
        await rejection(
          `INSERT INTO store_credit_entries (customer_id, amount, reason, occurred_at) VALUES ($1, 0, 'adjusted', now())`,
          [customerId],
        ),
      ).toBe('store_credit_entries_amount_non_zero');
      const other = await seedShop(t.db);
      const { rows } = await query<{ id: string }>(
        url,
        `INSERT INTO shifts (till_id, branch_id, user_id, opening_float, opened_at) VALUES ($1, $2, $3, 0, now()) RETURNING id`,
        [other.tillId, other.branchId, other.userId],
      );
      expect(
        await rejection(
          `INSERT INTO cash_movements (shift_id, amount, reason, user_id, occurred_at) VALUES ($1, 0, 'x', $2, now())`,
          [rows[0]!.id, other.userId],
        ),
      ).toBe('cash_movements_amount_non_zero');
    });
  });

  describe('paid_total with refunds (AC-11)', () => {
    it('lets a refund bring a return order to zero balance', async () => {
      const original = await seedOrder(t.db, shop);
      const returnId = await seedOrder(t.db, shop, { kind: 'return', originalOrderId: original });
      await seedPayment(t.db, returnId, -1500);
      const [row] = await t.db.select().from(schema.orders).where(eq(schema.orders.id, returnId));
      expect(row?.paidTotal).toBe(-1500);
    });

    it('subtracts a refund payment from what a sale has collected', async () => {
      const orderId = await seedOrder(t.db, shop);
      await seedPayment(t.db, orderId, 2000);
      await seedPayment(t.db, orderId, -500);
      const [row] = await t.db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
      expect(row?.paidTotal).toBe(1500);
    });
  });

  describe('caches written by triggers reach the change feed (AC-6, AC-11, AC-12)', () => {
    const rowVersion = async (table: 'orders' | 'customers', id: string) =>
      BigInt(
        (await query<{ v: string }>(url, `SELECT row_version::text AS v FROM ${table} WHERE id = $1`, [id])).rows[0]!.v,
      );

    it('bumps the order row_version when a payment changes paid_total', async () => {
      const orderId = await seedOrder(t.db, shop);
      const before = await rowVersion('orders', orderId);
      await seedPayment(t.db, orderId, 100);
      expect(await rowVersion('orders', orderId)).toBeGreaterThan(before);
    });

    it('bumps the customer row_version when a credit entry changes the balance', async () => {
      const customerId = newId(customerIdSchema);
      await t.db.insert(schema.customers).values({ id: customerId, name: 'Bola' });
      const before = await rowVersion('customers', customerId);
      await query(
        url,
        `INSERT INTO store_credit_entries (customer_id, amount, reason, occurred_at) VALUES ($1, 100, 'issued', now())`,
        [customerId],
      );
      expect(await rowVersion('customers', customerId)).toBeGreaterThan(before);
    });
  });

  describe('deferred batches keep the credit cache right (AC-12, AC-13)', () => {
    it('counts a credit entry inserted before its customer once the batch commits', async () => {
      const customerId = newId(customerIdSchema);
      const client = await t.pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SET CONSTRAINTS ALL DEFERRED');
        await client.query(
          `INSERT INTO store_credit_entries (customer_id, amount, reason, occurred_at) VALUES ($1, 800, 'issued', now())`,
          [customerId],
        );
        await client.query(`INSERT INTO customers (id, name) VALUES ($1, 'Late')`, [customerId]);
        await client.query('COMMIT');
      } finally {
        await client.query('ROLLBACK').catch(() => undefined);
        client.release();
      }
      const [row] = await t.db.select().from(schema.customers).where(eq(schema.customers.id, customerId));
      expect(row?.creditBalance).toBe(800);
    });
  });

  describe('updated_at on tables that are not pulled (AC-7)', () => {
    it('sets updated_at when a till row changes, and leaves it alone when nothing changes', async () => {
      const read = async () =>
        (await query<{ updated_at: Date }>(url, 'SELECT updated_at FROM tills WHERE id = $1', [shop.tillId])).rows[0]!
          .updated_at;
      await query(url, `UPDATE tills SET updated_at = '2000-01-01T00:00:00Z' WHERE id = $1`, [shop.tillId]);
      const stamped = await read();
      expect(stamped.getUTCFullYear()).toBeGreaterThan(2000);
      await query(url, 'UPDATE tills SET name = name WHERE id = $1', [shop.tillId]);
      expect(await read()).toEqual(stamped);
    });
  });

  describe('stackpos_apply_conventions (AC-6, AC-7, AC-13)', () => {
    it('is safe to run again: it adds no trigger the first run did not', async () => {
      const count = async () =>
        Number(
          (
            await query<{ n: string }>(
              url,
              `SELECT count(*) AS n FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
                 JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT t.tgisinternal`,
            )
          ).rows[0]!.n,
        );
      const before = await count();
      await query(url, 'SELECT stackpos_apply_conventions()');
      expect(await count()).toBe(before);
    });
  });
});
