import { describe, expect, it, vi } from 'vitest';
import { checkModuleRegistry, defineModule } from '../modules/definition.js';
import { z } from 'zod';
import { buildPricingContext } from './context.js';
import { resolveModuleState } from '../modules/state.js';
import { defineCharge, type ChargeView } from './charges.js';
import { defineStrategy } from './strategies.js';
import { priceOrder, type PricingResult } from './price-order.js';
import {
  CONSUMPTION_ADDED,
  VAT_ADDED,
  VAT_INCLUDED,
  context,
  coreContext,
  fixed,
  item,
  itemId,
  otherModule,
  percent,
  sale,
  testModule,
  uuid,
} from './pricing.spec-helpers.js';
import { priceReturnLine } from './returns.js';
import type { DiscountInput, ItemLineInput, PricedOrder } from './schemas.js';
import { verifyPricedOrder } from './verify.js';

function ok(result: PricingResult): PricedOrder {
  if (!result.ok) throw new Error(`expected a priced order, got ${JSON.stringify(result.issues)}`);
  return result.order;
}
function codes(result: PricingResult): string[] {
  if (result.ok) throw new Error('expected issues, got a priced order');
  return result.issues.map((i) => i.code);
}

describe('priceOrder: the happy path (AC-1, AC-5, AC-6, AC-7)', () => {
  it('prices added and included VAT with a 10% order discount', () => {
    const order = ok(
      priceOrder(
        sale([item(1, 150_000, 2000, { taxes: [VAT_ADDED] }), item(2, 322_500, 1000, { taxes: [VAT_INCLUDED] })], {
          orderDiscounts: [percent(1000, 'Staff 10%')],
        }),
        coreContext(),
      ),
    );
    expect(order).toEqual({
      pricingVersion: 1,
      kind: 'sale',
      lines: [
        {
          itemId: itemId(1),
          lineNo: 1,
          unitPrice: 150_000,
          quantityMilli: 2000,
          unit: 'each',
          lineSubtotal: 300_000,
          lineDiscount: 30_000,
          lineTax: 20_250,
          lineTotal: 290_250,
          voided: false,
          modifiers: [],
          taxes: [{ ...VAT_ADDED, amount: 20_250 }],
        },
        {
          itemId: itemId(2),
          lineNo: 2,
          unitPrice: 322_500,
          quantityMilli: 1000,
          unit: 'each',
          lineSubtotal: 322_500,
          lineDiscount: 32_250,
          lineTax: 20_250,
          lineTotal: 290_250,
          voided: false,
          modifiers: [],
          taxes: [{ ...VAT_INCLUDED, amount: 20_250 }],
        },
      ],
      discounts: [{ scope: 'order', position: 0, name: 'Staff 10%', kind: 'percent', value: 1000, amount: 62_250 }],
      subtotal: 622_500,
      discountTotal: 62_250,
      taxTotal: 40_500,
      total: 580_500,
    });
  });

  it('gives the same output for the same input, in canonical order', () => {
    const input = sale([item(2, 100, 1000, { taxes: [CONSUMPTION_ADDED, VAT_ADDED] }), item(1, 333, 1500)]);
    const a = ok(priceOrder(input, coreContext()));
    const b = ok(priceOrder(structuredClone(input), coreContext()));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.lines.map((l) => l.lineNo)).toEqual([1, 2]);
    expect(a.lines[1]?.taxes.map((t) => t.taxRateId)).toEqual([VAT_ADDED.taxRateId, CONSUMPTION_ADDED.taxRateId]);
  });

  it('prices an empty order as zero', () => {
    expect(ok(priceOrder(sale([]), coreContext()))).toMatchObject({ lines: [], subtotal: 0, total: 0 });
  });
});

describe('priceOrder: rounding and modifiers (AC-2, AC-3)', () => {
  it('rounds 7.5% on ₦3.33 to 25 kobo', () => {
    const order = ok(priceOrder(sale([item(1, 333, 1000, { taxes: [VAT_ADDED] })]), coreContext()));
    expect(order.lines[0]).toMatchObject({ lineTax: 25, lineTotal: 358 });
  });

  it('rounds the base and each modifier once on a fractional quantity', () => {
    const cheese = { modifierId: uuid(77) as never, groupName: 'Extras', name: 'Cheese', unitPrice: 30_000 };
    const order = ok(priceOrder(sale([item(1, 150_000, 1234, { modifiers: [cheese] })]), coreContext()));
    expect(order.lines[0]).toMatchObject({ lineSubtotal: 185_100 + 37_020, lineTotal: 222_120 });
    expect(order.lines[0]?.modifiers[0]).toMatchObject({ quantityMilli: 1000, amount: 37_020 });
  });
});

describe('priceOrder: discounts (AC-4, AC-5, AC-11)', () => {
  it('applies one line discount and keeps a 0 row for a percent on a free line', () => {
    const order = ok(
      priceOrder(
        sale([item(1, 1000, 1000, { discounts: [fixed(1000)] }), item(2, 0, 1000, { discounts: [percent(500)] })]),
        coreContext(),
      ),
    );
    expect(order.lines.map((l) => l.lineTotal)).toEqual([0, 0]);
    expect(order.discounts.map((d) => [d.scope, d.lineNo, d.amount])).toEqual([
      ['line', 1, 1000],
      ['line', 2, 0],
    ]);
  });

  it('refuses a second line discount, an oversized fixed discount and a bad value, all at once', () => {
    const result = priceOrder(
      sale(
        [
          item(1, 1000, 1000, { discounts: [percent(100), percent(200)] }),
          item(2, 300, 1000, { discounts: [fixed(500)] }),
          item(3, 300, 1000, { discounts: [percent(20_000)] }),
        ],
        { orderDiscounts: [fixed(0)] },
      ),
      coreContext(),
    );
    expect(codes(result)).toEqual(['multiple_line_discounts', 'discount_invalid', 'discount_invalid']);
    const oversize = priceOrder(sale([item(2, 300, 1000, { discounts: [fixed(500)] })]), coreContext());
    expect(codes(oversize)).toEqual(['discount_exceeds_line']);
  });

  it('applies order discounts in sequence and records their position', () => {
    const lines = [item(1, 10_000, 1000)];
    const fixedFirst = ok(priceOrder(sale(lines, { orderDiscounts: [fixed(1000), percent(1000)] }), coreContext()));
    const percentFirst = ok(priceOrder(sale(lines, { orderDiscounts: [percent(1000), fixed(1000)] }), coreContext()));
    expect(fixedFirst.discountTotal).toBe(1000 + 900);
    expect(percentFirst.discountTotal).toBe(1000 + 1000);
    expect(fixedFirst.discounts.map((d) => [d.position, d.kind, d.amount])).toEqual([
      [0, 'fixed', 1000],
      [1, 'percent', 900],
    ]);
  });

  it('spreads an order discount by largest remainder, after line discounts', () => {
    const order = ok(
      priceOrder(
        sale([item(1, 3000, 1000), item(2, 2500, 1000, { discounts: [fixed(500)] }), item(3, 1000, 1000)], {
          orderDiscounts: [fixed(1000)],
        }),
        coreContext(),
      ),
    );
    expect(order.lines.map((l) => l.lineDiscount)).toEqual([500, 500 + 333, 167]);
    expect(order.discountTotal).toBe(1500);
  });

  it('takes a fixed order discount equal to everything that remains', () => {
    const input = sale([item(1, 600, 1000), item(2, 400, 1000)], { orderDiscounts: [fixed(1000)] });
    const order = ok(priceOrder(input, coreContext()));
    expect(order.lines.map((l) => l.lineDiscount)).toEqual([600, 400]);
    expect(order).toMatchObject({ discountTotal: 1000, total: 0 });
  });

  it('lists line discounts by line number, then order discounts by position', () => {
    const lines = [3, 1, 2].map((n) => item(n, 1000, 1000, { discounts: [fixed(n)] }));
    const order = ok(priceOrder(sale(lines, { orderDiscounts: [fixed(50), fixed(40)] }), coreContext()));
    expect(order.discounts.map((d) => [d.scope, d.lineNo ?? d.position, d.amount])).toEqual([
      ['line', 1, 1],
      ['line', 2, 2],
      ['line', 3, 3],
      ['order', 0, 50],
      ['order', 1, 40],
    ]);
  });

  it('refuses an order discount larger than what remains', () => {
    const result = priceOrder(sale([item(1, 1000, 1000)], { orderDiscounts: [fixed(1001)] }), coreContext());
    expect(codes(result)).toEqual(['discount_exceeds_order']);
  });
});

describe('priceOrder: tax modes (AC-6)', () => {
  it('mixes an included VAT and an added consumption tax on a discounted line', () => {
    const order = ok(
      priceOrder(
        sale([item(1, 21_500, 1000, { taxes: [VAT_INCLUDED, { ...CONSUMPTION_ADDED }], discounts: [percent(5000)] })]),
        coreContext(),
      ),
    );
    expect(order.lines[0]).toMatchObject({ lineSubtotal: 21_500, lineDiscount: 10_750, lineTax: 1250 });
    expect(order.lines[0]?.taxes.map((t) => t.amount)).toEqual([750, 500]);
    expect(order.lines[0]?.lineTotal).toBe(10_750 + 500);
  });

  it('refuses the same tax rate twice on a line', () => {
    expect(codes(priceOrder(sale([item(1, 100, 1000, { taxes: [VAT_ADDED, VAT_ADDED] })]), coreContext()))).toEqual([
      'tax_rate_duplicate',
    ]);
  });
});

describe('priceOrder: voided lines (AC-7)', () => {
  it('keeps a voided line priced but out of totals, allocation and charges', () => {
    const ctx = context([testModule]);
    const order = ok(
      priceOrder(
        sale(
          [
            item(1, 10_000, 1000, { taxes: [VAT_ADDED] }),
            item(2, 5000, 1000, { voided: true, discounts: [fixed(100)], taxes: [VAT_ADDED] }),
          ],
          { orderDiscounts: [fixed(1000)] },
        ),
        ctx,
      ),
    );
    const voided = order.lines.find((l) => l.lineNo === 2);
    expect(voided).toMatchObject({ voided: true, lineDiscount: 100, lineTax: 368 });
    expect(order.lines.find((l) => l.lineNo === 1)?.lineDiscount).toBe(1000);
    const charge = order.lines.find((l) => l.chargeKey !== undefined);
    expect(charge?.lineSubtotal).toBe(900); // 10% of the 9000 net of line 1 only
    expect(order.subtotal).toBe(10_000 + 900);
    expect(order.discounts.map((d) => [d.scope, d.lineNo, d.amount])).toEqual([
      ['line', 2, 100],
      ['order', undefined, 1000],
    ]);
  });
});

describe('priceOrder: strategies (AC-8, AC-11)', () => {
  it('prices a module strategy and refuses it once the module is off', () => {
    const line = { ...item(1, 0, 0), strategy: 'test.per_kg', strategyInput: { pricePerKg: 150_000, grams: 1234 } };
    const order = ok(priceOrder(sale([line]), context([testModule])));
    expect(order.lines[0]).toMatchObject({ unit: 'kg', quantityMilli: 1234, lineSubtotal: 185_100 });
    expect(codes(priceOrder(sale([line]), context([testModule], [])))).toEqual(['pricing_strategy_unknown']);
    expect(codes(priceOrder(sale([{ ...line, strategy: 'test.nope' }]), context([testModule])))).toEqual([
      'pricing_strategy_unknown',
    ]);
  });

  it('turns bad strategy input, a float result and a throw into issues', () => {
    const ctx = context([testModule]);
    const bad = priceOrder(
      sale([
        { ...item(1, 0, 0), strategy: 'test.per_kg', strategyInput: { pricePerKg: 'x' } },
        { ...item(2, 0, 0), strategy: 'test.float', strategyInput: {} },
        { ...item(3, 0, 0), strategy: 'test.throws', strategyInput: {} },
      ]),
      ctx,
    );
    expect(codes(bad)).toEqual(['strategy_input_invalid', 'strategy_result_invalid', 'strategy_failed']);
  });

  it('refuses an item line without a positive quantity', () => {
    expect(codes(priceOrder(sale([item(1, 100, -1000)]), coreContext()))).toEqual(['quantity_not_positive']);
    expect(codes(priceOrder(sale([item(1, 100, 0)]), coreContext()))).toEqual(['quantity_not_positive']);
  });

  it('reports duplicate keys and bad prefixes at registry check', () => {
    const strategy = defineStrategy({
      key: 'test.per_kg',
      input: z.object({}),
      resolve: () => ({ unitPrice: 0, quantityMilli: 1000, unit: 'each' }),
    });
    const twin = defineModule({ ...testModule, key: 'twin', pricingStrategies: [strategy] });
    const problems = checkModuleRegistry([testModule, twin]);
    expect(problems.some((p) => p.includes('must be "twin.<name>"'))).toBe(true);
    const state = resolveModuleState({ knownKeys: [], primaryModule: null, rows: [], gate: () => true });
    expect(() => buildPricingContext({ modules: [testModule, twin], state, branchId: uuid(1), taxRates: [] })).toThrow(
      'module registry is invalid',
    );
  });

  it('refuses duplicate line numbers across every kind of line', () => {
    const result = priceOrder(
      sale([item(1, 100, 1000), item(1, 100, 1000)], {
        chargeLines: [{ chargeKey: 'test.service_charge', itemId: itemId(5), lineNo: 1 }],
      }),
      context([testModule]),
    );
    expect(codes(result)).toEqual(['duplicate_line_no', 'duplicate_line_no']);
  });
});

describe('priceOrder: charges (AC-9)', () => {
  it('adds a service charge with VAT on the discounted items, after them', () => {
    const order = ok(
      priceOrder(
        sale([item(1, 10_000, 1000, { taxes: [VAT_ADDED] })], { orderDiscounts: [percent(1000)] }),
        context([testModule, otherModule]),
      ),
    );
    expect(order.lines.map((l) => [l.lineNo, l.chargeKey])).toEqual([
      [1, undefined],
      [2, 'test.service_charge'],
    ]);
    expect(order.lines[1]).toMatchObject({
      itemId: itemId(900),
      unitPrice: 900,
      quantityMilli: 1000,
      unit: 'each',
      lineSubtotal: 900,
      lineDiscount: 0,
      lineTax: 68,
      lineTotal: 968,
      chargeName: 'Service charge',
    });
    expect(order.discounts).toHaveLength(1);
    expect(order.lines[0]?.lineDiscount).toBe(1000);
  });

  it("runs only the order's own module's charges, and honours options", () => {
    const ctx = context([testModule, otherModule]);
    const lines = [item(1, 10_000, 1000)];
    expect(ok(priceOrder(sale(lines, { module: 'other' }), ctx)).lines.map((l) => l.chargeKey)).toEqual([
      undefined,
      'other.delivery',
    ]);
    const takeaway = sale(lines, { chargeOptions: { 'test.service_charge': 'takeaway' } });
    expect(ok(priceOrder(takeaway, ctx)).lines).toHaveLength(1);
    const bad = sale(lines, { chargeOptions: { 'test.service_charge': 'drive_through' } });
    expect(codes(priceOrder(bad, ctx))).toEqual(['charge_options_invalid']);
  });

  it('keeps a stored charge line ID and number when an item is added after it', () => {
    const ctx = context([testModule]);
    const order = ok(
      priceOrder(
        sale([item(1, 10_000, 1000), item(3, 5000, 1000)], {
          chargeLines: [{ chargeKey: 'test.service_charge', itemId: itemId(42), lineNo: 2 }],
        }),
        ctx,
      ),
    );
    expect(order.lines.map((l) => [l.lineNo, l.itemId])).toEqual([
      [1, itemId(1)],
      [2, itemId(42)],
      [3, itemId(3)],
    ]);
    expect(order.lines[1]?.lineSubtotal).toBe(1500);
  });

  it('numbers a new charge above every line in use', () => {
    const order = ok(priceOrder(sale([item(4, 10_000, 1000), item(2, 100, 1000)]), context([testModule])));
    expect(order.lines.map((l) => l.lineNo)).toEqual([2, 4, 5]);
  });

  it('refuses a discount on a charge line', () => {
    const result = priceOrder(
      sale([item(1, 10_000, 1000)], {
        chargeLines: [{ chargeKey: 'test.service_charge', itemId: itemId(42), lineNo: 2, discounts: [percent(100)] }],
      }),
      context([testModule]),
    );
    expect(codes(result)).toEqual(['line_discount_on_charge']);
  });

  it('turns a bad charge step into charge_invalid', () => {
    const broken = defineModule({
      ...testModule,
      key: 'broken',
      pricingStrategies: [],
      charges: [
        {
          key: 'broken.throws',
          options: z.undefined().optional(),
          compute: () => {
            throw new Error('boom');
          },
        },
        {
          key: 'broken.wrong_key',
          options: z.undefined().optional(),
          compute: () => ({ chargeKey: 'broken.other', name: 'X', amount: 1, taxes: [] }),
        },
        {
          key: 'broken.float',
          options: z.undefined().optional(),
          compute: () => ({ chargeKey: 'broken.float', name: 'X', amount: 1.5, taxes: [] }),
        },
      ],
    });
    const result = priceOrder(sale([item(1, 100, 1000)], { module: 'broken' }), context([broken], ['broken']));
    expect(codes(result)).toEqual(['charge_invalid', 'charge_invalid', 'charge_invalid']);
  });
});

describe('priceOrder: range (AC-12)', () => {
  it('refuses an amount outside the safe range instead of a wrong number', () => {
    const result = priceOrder(sale([item(1, Number.MAX_SAFE_INTEGER - 1, 5000)]), coreContext());
    expect(codes(result)).toContain('money_out_of_range');
  });
});

describe('priceOrder: never throws, never drops a line (AC-8, AC-11)', () => {
  const boom = (): never => {
    throw new Error('boom');
  };
  const contextWith = (extra: object) => context([{ ...testModule, pricingStrategies: [], charges: [], ...extra }]);
  const odd = { strategy: 'test.odd', strategyInput: {} };

  it.each([undefined, null])('refuses a strategy that returns %s instead of dropping the line', (nothing) => {
    const strategy = defineStrategy({ key: 'test.odd', input: z.object({}), resolve: () => nothing as never });
    const result = priceOrder(
      sale([item(1, 500, 1000), item(2, 0, 0, odd)]),
      contextWith({ pricingStrategies: [strategy] }),
    );
    expect(result).toMatchObject({ ok: false, issues: [{ code: 'strategy_result_invalid', lineNo: 2 }] });
  });

  it('reports a strategy whose input schema throws', () => {
    const strategy = defineStrategy({ key: 'test.odd', input: z.any().transform(boom), resolve: boom });
    const result = priceOrder(sale([item(1, 0, 0, odd)]), contextWith({ pricingStrategies: [strategy] }));
    expect(codes(result)).toEqual(['strategy_failed']);
  });

  it('reports a charge step whose options schema throws', () => {
    const charge = defineCharge({
      key: 'test.odd',
      options: z.any().transform((value: unknown) => (value === undefined ? value : boom())),
      compute: () => undefined,
    });
    const input = sale([item(1, 500, 1000)], { chargeOptions: { 'test.odd': 1 } });
    expect(codes(priceOrder(input, contextWith({ charges: [charge] })))).toEqual(['charge_invalid']);
  });

  it('reports a malformed item ID on an item line and on a stored charge line', () => {
    const bad = 'nope' as never;
    const result = priceOrder(
      sale([item(1, 500, 1000, { itemId: bad })], {
        chargeLines: [{ chargeKey: 'test.service_charge', itemId: bad, lineNo: 2 }],
      }),
      context([testModule]),
    );
    expect(result).toMatchObject({
      ok: false,
      issues: [
        { code: 'input_invalid', lineNo: 1 },
        { code: 'input_invalid', lineNo: 2 },
      ],
    });
  });

  it('reports a line number past the safe integer range, given or worked out for a charge', () => {
    const at = (lineNo: number) => sale([{ ...item(1, 500, 1000), lineNo }]);
    expect(codes(priceOrder(at(2 ** 60), coreContext()))).toEqual(['input_invalid']);
    expect(codes(priceOrder(at(Number.MAX_SAFE_INTEGER), context([testModule])))).toEqual(['input_invalid']);
  });

  it.each([
    ['kind', { kind: 'refund' }, 'kind'],
    ['kind (missing)', { kind: undefined }, 'kind'],
    ['lines', { lines: undefined }, 'lines'],
    ['line', { lines: [null] }, 'lines.0'],
    ['orderDiscounts', { orderDiscounts: 5 }, 'orderDiscounts'],
    ['order discount', { orderDiscounts: [null] }, 'orderDiscounts.0'],
    ['chargeLines', { chargeLines: {} }, 'chargeLines'],
    ['charge line', { chargeLines: [null] }, 'chargeLines.0'],
  ])('reports a malformed %s as input_invalid', (_what, change, path) => {
    const input = { ...sale([item(1, 500, 1000)]), ...change } as never;
    const result = priceOrder(input, coreContext());
    expect(result).toEqual({ ok: false, issues: [{ code: 'input_invalid', message: `${path} is malformed` }] });
  });

  it.each(['modifiers', 'taxes', 'discounts'])('names the line when its %s list is malformed', (list) => {
    for (const bad of [5, {}, [null]]) {
      const input = sale([item(1, 500, 1000), { ...item(7, 500, 1000), [list]: bad }]);
      expect(priceOrder(input, coreContext())).toMatchObject({
        ok: false,
        issues: [{ code: 'input_invalid', lineNo: 7 }],
      });
    }
  });
});

describe('priceOrder: when charge steps run, and what they see (AC-7, AC-9)', () => {
  const sold = () => sale([item(1, 10_000, 1000, { taxes: [VAT_ADDED] })]);

  it("adds no charge when the order's own module is off for the branch", () => {
    const order = ok(priceOrder(sold(), context([testModule], [])));
    expect(order.lines.map((l) => l.chargeKey)).toEqual([undefined]);
  });

  it('adds no charge to a return order', () => {
    const ctx = context([testModule]);
    const original = ok(priceOrder(sold(), ctx)).lines[0]!;
    const back = priceReturnLine(original, -1000, itemId(50), 1);
    if (!back.ok) throw new Error('setup');
    const order = ok(
      priceOrder({ kind: 'return', module: 'test', lines: [{ type: 'returned', line: back.line }] }, ctx),
    );
    expect(order.lines.map((l) => l.itemId)).toEqual([itemId(50)]);
  });

  it('shows the step the priced item lines, their net and their total, without voided or returned lines', () => {
    const compute = vi.fn<(view: ChargeView) => undefined>();
    const charge = defineCharge({ key: 'test.spy', options: z.undefined().optional(), compute });
    const ctx = context([{ ...testModule, charges: [charge] }]);
    const original = ok(priceOrder(sold(), coreContext())).lines[0]!;
    const back = priceReturnLine(original, -1000, itemId(50), 4);
    if (!back.ok) throw new Error('setup');
    const lines = [
      item(1, 10_000, 1000, { taxes: [VAT_ADDED], discounts: [fixed(1000)] }),
      item(2, 2150, 1000, { taxes: [VAT_INCLUDED] }),
      item(3, 7000, 1000, { voided: true }),
      { type: 'returned' as const, line: back.line },
    ];
    ok(priceOrder(sale(lines), ctx));
    const view = compute.mock.calls[0]![0];
    expect(view.lines.map((l) => l.lineNo)).toEqual([1, 2]);
    expect(view.itemsNet).toBe(9000 + 2150);
    expect(view.itemsTotal).toBe(9000 + 675 + 2150);
    expect(view.taxRates).toEqual([VAT_ADDED, CONSUMPTION_ADDED]);
  });

  it('runs the steps in key order, however the module lists them', () => {
    const step = (key: string) =>
      defineCharge({
        key,
        options: z.undefined().optional(),
        compute: () => ({ chargeKey: key, name: key, amount: 10, taxes: [] }),
      });
    const ctx = context([{ ...testModule, charges: [step('test.cc'), step('test.aa'), step('test.bb')] }]);
    const order = ok(priceOrder(sold(), ctx));
    expect(order.lines.slice(1).map((l) => [l.lineNo, l.chargeKey])).toEqual([
      [2, 'test.aa'],
      [3, 'test.bb'],
      [4, 'test.cc'],
    ]);
  });

  it('does not run a step whose options were refused', () => {
    const compute = vi.fn<() => undefined>();
    const charge = defineCharge({ key: 'test.spy', options: z.string().optional(), compute });
    const input = sale([item(1, 100, 1000)], { chargeOptions: { 'test.spy': 5 } });
    expect(codes(priceOrder(input, context([{ ...testModule, charges: [charge] }])))).toEqual([
      'charge_options_invalid',
    ]);
    expect(compute).not.toHaveBeenCalled();
  });
});

describe('priceOrder: values the engine refuses (AC-8, AC-9, AC-11)', () => {
  const line = (extra: Partial<ItemLineInput>) => priceOrder(sale([item(1, 500, 1000, extra)]), coreContext());

  it('refuses a sold line passed off as a returned one (AC-10)', () => {
    const { order } = line({}) as { order: PricedOrder };
    const result = priceOrder(
      { kind: 'return', module: 'core', lines: [{ type: 'returned', line: order.lines[0]! }] },
      coreContext(),
    );
    expect(result).toMatchObject({ ok: false, issues: [{ code: 'return_line_not_negative', lineNo: 1 }] });
  });

  it('refuses a malformed returned line and prices nothing', () => {
    const result = priceOrder(sale([{ type: 'returned', line: { lineNo: 2 } as never }]), coreContext());
    expect(codes(result)).toEqual(['input_invalid']);
  });

  it.each([
    ['key', { chargeKey: 'Service charge' }],
    ['line number', { lineNo: 0 }],
    ['fractional line number', { lineNo: 2.5 }],
  ])('refuses a stored charge line with a bad %s', (_what, change) => {
    const ref = { chargeKey: 'test.service_charge', itemId: itemId(9), lineNo: 2, ...change };
    const result = priceOrder(sale([item(1, 500, 1000)], { chargeLines: [ref] }), context([testModule]));
    expect(codes(result)).toEqual(['input_invalid']);
  });

  it.each([percent(0), percent(10_001), fixed(0), fixed(-5), fixed(1.5), { ...percent(5), kind: 'gift' } as never])(
    'refuses the discount %o',
    (discount: DiscountInput) => {
      expect(codes(line({ discounts: [discount] }))).toEqual(['discount_invalid']);
      const whole = sale([item(1, 500, 1000)], { orderDiscounts: [discount] });
      expect(codes(priceOrder(whole, coreContext()))).toEqual(['discount_invalid']);
    },
  );

  it.each([-1, 10_001, 7.5])('refuses a tax rate of %s basis points', (rateBp) => {
    expect(codes(line({ taxes: [{ ...VAT_ADDED, rateBp }] }))).toEqual(['input_invalid']);
  });

  it.each([0, -1000, 0.5])('refuses a modifier quantity of %s', (quantityMilli) => {
    const modifier = {
      modifierId: uuid(77) as never,
      groupName: 'Extras',
      name: 'Cheese',
      unitPrice: 1,
      quantityMilli,
    };
    expect(codes(line({ modifiers: [modifier] }))).toEqual(['input_invalid']);
  });

  it('refuses an empty unit from the cart or from a strategy', () => {
    expect(codes(line({ strategyInput: { unitPrice: 1, quantityMilli: 1000, unit: '' } }))).toEqual([
      'strategy_input_invalid',
    ]);
    const strategy = defineStrategy({
      key: 'test.blank',
      input: z.object({}),
      resolve: () => ({ unitPrice: 1, quantityMilli: 1000, unit: '' }),
    });
    const ctx = context([{ ...testModule, pricingStrategies: [strategy] }]);
    const input = sale([item(1, 0, 0, { strategy: 'test.blank', strategyInput: {} })]);
    expect(codes(priceOrder(input, ctx))).toEqual(['strategy_result_invalid']);
  });

  it.each([{ name: '' }, { amount: -1 }])('refuses a charge result with %o', (change) => {
    const charge = defineCharge({
      key: 'test.odd',
      options: z.undefined().optional(),
      compute: () => ({ chargeKey: 'test.odd', name: 'Fee', amount: 1, taxes: [], ...change }),
    });
    const ctx = context([{ ...testModule, charges: [charge] }]);
    expect(codes(priceOrder(sale([item(1, 500, 1000)]), ctx))).toEqual(['charge_invalid']);
  });
});

describe('priceOrder: property (AC-2, AC-5, AC-7, AC-13, AC-16)', () => {
  it('keeps every identity on random whole orders, and the recheck agrees', () => {
    let state = 11;
    const next = (below: number) => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return Math.floor((state / 2 ** 32) * below);
    };
    const ctx = context([testModule]);
    const rates = [VAT_ADDED, VAT_INCLUDED, { ...CONSUMPTION_ADDED, inclusive: true }, CONSUMPTION_ADDED];
    const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
    const refusals = new Set<string>();
    let priced = 0;
    for (let i = 0; i < 300; i += 1) {
      const lines = Array.from({ length: 1 + next(4) }, (_, n) =>
        item(n + 1, 100 + next(50_000), 1 + next(5000), {
          taxes: [rates[next(2)]!, rates[2 + next(2)]!].slice(next(3)),
          modifiers: Array.from({ length: next(3) }, () => ({
            modifierId: uuid(77) as never,
            groupName: 'Extras',
            name: 'Cheese',
            unitPrice: next(900),
            quantityMilli: 1 + next(3000),
          })),
          discounts: next(2) ? [percent(1 + next(10_000))] : [],
          voided: next(5) === 0,
        }),
      );
      const orderDiscounts = Array.from({ length: next(3) }, () => (next(2) ? percent(1 + next(4000)) : fixed(1)));
      const result = priceOrder(sale(lines, { orderDiscounts }), ctx);
      if (!result.ok) {
        codes(result).forEach((code) => refusals.add(code));
        continue;
      }
      priced += 1;
      const { order } = result;
      for (const l of order.lines) {
        const added = sum(l.taxes.filter((t) => !t.inclusive).map((t) => t.amount));
        expect(l.lineTax).toBe(sum(l.taxes.map((t) => t.amount)));
        expect(l.lineTotal).toBe(l.lineSubtotal - l.lineDiscount + added);
        expect(l.lineDiscount).toBeGreaterThanOrEqual(0);
        expect(l.lineDiscount).toBeLessThanOrEqual(l.lineSubtotal);
      }
      const live = order.lines.filter((l) => !l.voided);
      const liveNos = new Set(live.map((l) => l.lineNo));
      expect(order.subtotal).toBe(sum(live.map((l) => l.lineSubtotal)));
      expect(order.taxTotal).toBe(sum(live.map((l) => l.lineTax)));
      expect(order.total).toBe(sum(live.map((l) => l.lineTotal)));
      const rows = order.discounts.filter((d) => d.scope === 'order' || liveNos.has(d.lineNo!));
      expect(order.discountTotal).toBe(sum(rows.map((d) => d.amount)));
      expect(verifyPricedOrder(order, { chargeKeys: ctx.chargeKeys })).toEqual({ ok: true });
    }
    expect(priced).toBeGreaterThan(200);
    // The only refusal these inputs allow: ₦0.01 off an order with nothing left.
    expect([...refusals]).toEqual(['discount_exceeds_order']);
  });
});
