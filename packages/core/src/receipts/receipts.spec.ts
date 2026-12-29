// covers: spec 0010 AC-2, AC-3, AC-5, AC-8.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildReceipt,
  buildTestReceipt,
  formatDecimal,
  receiptFactsSchema,
  type PricedOrder,
  type ReceiptBlock,
  type ReceiptDocument,
  type ReceiptFacts,
} from '../index.js';

const fixtures = join(import.meta.dirname, '../../fixtures');
const read = (path: string): unknown => JSON.parse(readFileSync(join(fixtures, path), 'utf8'));
const id = (tail: number) => `01890a5d-ac96-774b-bcce-${tail.toString(16).padStart(12, '0')}`;
const AT = '2026-12-24T10:15:30.123Z';
const base = receiptFactsSchema.parse(read('contracts/ReceiptFacts/valid/full.json'));

type Change = Partial<Omit<ReceiptFacts, 'order'>> & {
  order?: PricedOrder;
  names?: readonly string[];
  paid?: object[];
};

/** Facts about a stored order with these prices. */
function facts({ order, names = [], paid, ...change }: Change = {}): ReceiptFacts {
  const whole = { ...base, ...change };
  if (!order) return receiptFactsSchema.parse(whole);
  const items = order.lines.map(({ modifiers: _m, taxes: _t, voided, itemId, chargeName, ...line }, index) => ({
    ...line,
    id: itemId,
    productName: names[index] ?? chargeName ?? `Product ${line.lineNo}`,
    ...(voided ? { voidedAt: AT } : {}),
  }));
  const rows = {
    order: {
      ...base.order.rows.order,
      subtotal: order.subtotal,
      discountTotal: order.discountTotal,
      taxTotal: order.taxTotal,
      total: order.total,
    },
    items,
    modifiers: order.lines.flatMap((line, l) =>
      line.modifiers.map((modifier, m) => ({ ...modifier, id: id(500 + l * 10 + m), orderItemId: line.itemId })),
    ),
    taxes: order.lines.flatMap((line, l) =>
      line.taxes.map((tax, t) => ({ ...tax, id: id(700 + l * 10 + t), orderItemId: line.itemId })),
    ),
    discounts: [],
  };
  const payments = paid ?? [{ method: 'cash', amount: order.total, status: 'succeeded' }];
  return receiptFactsSchema.parse({
    ...whole,
    order: {
      ...base.order,
      summary: { ...base.order.summary, total: order.total, paidTotal: order.total, status: 'completed' },
      rows,
      payments: payments.map((payment, index) => ({
        id: id(900 + index),
        orderId: base.order.summary.orderId,
        occurredAt: AT,
        ...payment,
      })),
    },
  });
}

const price = (file: string) => (read(`pricing/${file}`) as { expected: PricedOrder }).expected;
const pairs = ({ blocks }: ReceiptDocument) =>
  blocks.filter((block): block is Extract<ReceiptBlock, { type: 'pair' }> => block.type === 'pair');
const end = (document: ReceiptDocument, start: string) => pairs(document).find((pair) => pair.start === start)?.end;
/** `₦1,234.50`, `(₦1.00)` or `-₦3.00` back to minor units. */
const minor = (text: string) => Number(text.replace(/[^\d.-]/g, '').replace('.', ''));
const words = ({ blocks }: ReceiptDocument) =>
  blocks.map((block) =>
    'text' in block ? block.text : 'start' in block ? `${block.start} | ${block.end}` : block.type,
  );

describe('amounts on a receipt (AC-3)', () => {
  const files = readdirSync(join(fixtures, 'pricing')).filter((file) => file.endsWith('.json'));
  const sales = files.filter((file) => price(file).kind === 'sale');
  it('has sales to check', () => expect(sales.length).toBeGreaterThanOrEqual(8));

  it.each(sales)('%s adds up in print and equals the order', (file) => {
    const order = price(file);
    const receipt = buildReceipt(facts({ order }), 'picture');
    const live = order.lines.filter((line) => !line.voided);
    const lines = pairs(receipt).filter((pair) => pair.start.includes(' x '));
    expect(lines.map((pair) => minor(pair.end))).toEqual(live.map((line) => line.lineSubtotal));
    const subtotal = lines.reduce((sum, pair) => sum + minor(pair.end), 0);
    expect(subtotal).toBe(order.subtotal);

    const at = pairs(receipt);
    const total = at.findIndex((pair) => pair.start === 'TOTAL');
    const last = at.findLastIndex((pair) => pair.start.includes(' x ') || pair.start.startsWith('+ '));
    const between = at.slice(last + 1, total);
    expect(minor(at[total]!.end)).toBe(order.total);
    // Subtotal, minus the discount, plus each added tax. With neither of those the total stands alone.
    const steps = between.length === 0 ? [order.subtotal] : between.map((pair) => minor(pair.end));
    expect(between[0]?.start ?? 'Subtotal').toBe('Subtotal');
    expect(steps[0]).toBe(order.subtotal);
    expect(steps.reduce((sum, step) => sum + step, 0)).toBe(order.total);
  });
});

describe('what a receipt shows (AC-2)', () => {
  it('has every part in order', () => {
    const receipt = buildReceipt(
      facts({
        order: price('happy_path_vat_and_order_discount.json'),
        paid: [
          { method: 'cash', amount: 500_000, tendered: 600_000, changeGiven: 100_000, status: 'succeeded' },
          { method: 'bank_transfer', amount: 20_000, status: 'succeeded' },
          { method: 'card', amount: 1, status: 'failed' },
        ],
      }),
      'picture',
    );
    expect(words(receipt)).toMatchInlineSnapshot(`
      [
        "logo",
        "Mama's",
        "Main",
        "1 Marina, Lagos",
        "Tel: 0801 234 5678",
        "rule",
        "Order | T01-000127",
        "24 Dec 2026, 11:15",
        "Cashier | Ada",
        "rule",
        "Product 1",
        "2 x ₦1,500.00 | ₦3,000.00",
        "Product 2",
        "1 x ₦3,225.00 | ₦3,225.00",
        "rule",
        "Subtotal | ₦6,225.00",
        "Discount | -₦622.50",
        "VAT 7.5% | ₦202.50",
        "TOTAL | ₦5,805.00",
        "Cash | ₦6,000.00",
        "Change | ₦1,000.00",
        "Bank transfer | ₦200.00",
        "Includes VAT 7.5% | ₦202.50",
        "rule",
        "Thank you",
        "barcode",
      ]
    `);
  });

  it('leaves out what has no value', () => {
    const order = price('counter_tax_on_top.json');
    const receipt = buildReceipt(
      facts({ order, sellerName: undefined, hasLogo: false, branch: { name: 'Main' } }),
      'picture',
    );
    const seen = words(receipt).join('\n');
    expect(seen).not.toMatch(/Cashier|Tel|Discount|undefined|Change/);
    // The name stands in for the logo, so it is not said twice.
    expect(receipt.blocks.slice(0, 2)).toEqual([
      { type: 'logo', fallback: "Mama's" },
      { type: 'text', text: 'Main', align: 'center', size: 'normal', bold: false },
    ]);
  });

  it('shows the time on the wall clock of the shop', () => {
    const late = (timezone: string) =>
      words(buildReceipt(facts({ timezone }), 'picture')).find((text) => /2026/.test(text));
    expect(late('Africa/Lagos')).toMatch(/24 Dec 2026.*11:15/);
    expect(late('Pacific/Kiritimati')).toMatch(/25 Dec 2026.*00:15/);
  });

  it('writes quantities with their unit, unless the unit says nothing', () => {
    const quantity = (quantityMilli: number, unit: string) => {
      const order = price('zero_rate_and_free_line.json');
      const line = { ...order.lines[0]!, quantityMilli: quantityMilli as never, unit };
      return pairs(buildReceipt(facts({ order: { ...order, lines: [line] } }), 'picture'))
        .find((pair) => pair.start.includes(' x '))!
        .start.split(' x ')[0];
    };
    expect([quantity(2_000, 'each'), quantity(2_000, 'kg'), quantity(1_234, 'kg')]).toEqual(['2', '2 kg', '1.234 kg']);
    expect(formatDecimal(750, 2, 'en-NG')).toBe('7.5');
    expect(formatDecimal(1_234_500, 3, 'de-DE')).toBe('1.234,5');
  });
});

it('in text mode the currency is its code (AC-5)', () => {
  const receipt = buildReceipt(facts({ order: price('counter_tax_on_top.json') }), 'text');
  expect(JSON.stringify(receipt)).not.toContain('₦');
  expect(end(receipt, 'TOTAL')).toMatch(/^NGN\s/);
});

// The same documents are drawn by crates/printing. Run `pnpm --filter @stackpos/core test -u` after a wanted change.
describe('receipts the printing crate draws', () => {
  const full = {
    order: price('happy_path_vat_and_order_discount.json'),
    names: ['Ọ̀gẹ̀dẹ̀ sísun', 'Ɗan wake'],
    sellerName: 'Ṣọlá Ɗanladi',
    paid: [{ method: 'cash', amount: 1, tendered: 1_000_000, changeGiven: 50_000, status: 'succeeded' }],
    branch: {
      name: 'Ìkẹjà',
      address: '1 Marina Road, Lagos',
      phoneNumber: '0801 234 5678',
      receiptFooter: 'Ẹ ṣé!\nCome again',
    },
  };
  const long = {
    order: price('counter_tax_included.json'),
    names: [
      'Extra long grain parboiled rice from the northern fields, washed, sorted twice and packed by hand in a woven bag of 50 kg',
    ],
    hasLogo: false,
    branch: { name: 'Main' },
  };
  it.each([
    ['full', facts(full)],
    ['long_name', facts(long)],
  ])('%s', async (name, about) => {
    const documents = { picture: buildReceipt(about, 'picture'), text: buildReceipt(about, 'text') };
    await expect(`${JSON.stringify(documents, null, 2)}\n`).toMatchFileSnapshot(
      join(fixtures, `receipts/${name}.json`),
    );
  });
  it('test_print', async () => {
    const about = {
      businessName: "Mama's",
      tillName: 'Front',
      tillCode: 'T01',
      currency: base.currency,
      locale: 'en-NG',
      timezone: 'Africa/Lagos',
      at: AT as never,
    };
    const documents = { picture: buildTestReceipt(about, 'picture'), text: buildTestReceipt(about, 'text') };
    await expect(`${JSON.stringify(documents, null, 2)}\n`).toMatchFileSnapshot(
      join(fixtures, 'receipts/test_print.json'),
    );
  });
});
