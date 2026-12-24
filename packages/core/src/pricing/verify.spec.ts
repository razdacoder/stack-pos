import { describe, expect, it } from 'vitest';
import { toPricedOrder, type StoredOrderRows } from './from-rows.js';
import { priceOrder } from './price-order.js';
import { priceReturnLine } from './returns.js';
import { VAT_ADDED, context, fixed, item, itemId, percent, sale, testModule, uuid } from './pricing.spec-helpers.js';
import type { PricedLine, PricedOrder } from './schemas.js';
import { verifyPricedOrder } from './verify.js';

const ctx = context([testModule]);
const chargeKeys = ctx.chargeKeys;
const cheese = { modifierId: uuid(77) as never, groupName: 'Extras', name: 'Cheese', unitPrice: 300 };

function priced(): PricedOrder {
  const result = priceOrder(
    sale(
      [
        item(1, 10_000, 2000, { taxes: [VAT_ADDED], modifiers: [cheese], discounts: [percent(500)] }),
        item(2, 4500, 1000, { taxes: [VAT_ADDED], voided: true }),
        item(3, 3333, 1500),
      ],
      { orderDiscounts: [fixed(700), percent(1000)] },
    ),
    ctx,
  );
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.order;
}

/** A deep copy with one change, typed loosely so a test can tamper with branded fields. */
function tamper(order: PricedOrder, change: (o: Record<string, never> & PricedOrder) => void): PricedOrder {
  const copy = structuredClone(order) as Record<string, never> & PricedOrder;
  change(copy);
  return copy;
}

describe('verifyPricedOrder (AC-13)', () => {
  it('passes an untouched order, charge lines included', () => {
    const order = priced();
    expect(order.lines.some((l) => l.chargeKey === 'test.service_charge')).toBe(true);
    expect(verifyPricedOrder(order, { chargeKeys })).toEqual({ ok: true });
  });

  it('reports a tax row off by one kobo with its path', () => {
    const order = tamper(priced(), (o) => {
      const tax = o.lines[0]?.taxes[0];
      if (tax) (tax as { amount: number }).amount += 1;
    });
    const result = verifyPricedOrder(order, { chargeKeys });
    expect(result).toMatchObject({ ok: false });
    if (result.ok !== false) return;
    expect(result.differences).toContainEqual({
      path: `lines[lineNo=1].taxes[taxRateId=${VAT_ADDED.taxRateId}].amount`,
      expected: (order.lines[0]?.taxes[0]?.amount ?? 0) - 1,
      actual: order.lines[0]?.taxes[0]?.amount ?? 0,
    });
  });

  it('notices swapped order discount positions', () => {
    const order = tamper(priced(), (o) => {
      const orderDiscounts = o.discounts.filter((d) => d.scope === 'order');
      const [a, b] = orderDiscounts;
      if (a && b) {
        (a as { position: number }).position = 1;
        (b as { position: number }).position = 0;
      }
    });
    const result = verifyPricedOrder(order, { chargeKeys });
    expect(result.ok).toBe(false);
  });

  it('flags an unknown charge key and a discount on a charge line', () => {
    const order = tamper(priced(), (o) => {
      const charge = o.lines.find((l) => l.chargeKey !== undefined) as { chargeKey: string; lineDiscount: number };
      charge.chargeKey = 'test.made_up';
    });
    const result = verifyPricedOrder(order, { chargeKeys });
    expect(result).toMatchObject({
      ok: false,
      differences: expect.arrayContaining([expect.objectContaining({ path: 'lines[lineNo=4].chargeKey' })]),
    });

    const discounted = tamper(priced(), (o) => {
      const charge = o.lines.find((l) => l.chargeKey !== undefined) as { lineDiscount: number; lineTotal: number };
      charge.lineDiscount = 10;
    });
    expect(verifyPricedOrder(discounted, { chargeKeys }).ok).toBe(false);
  });

  it('rechecks returned lines against their originals, unverifiable when one is missing', () => {
    const sold = priced().lines[0] as PricedLine;
    const back = priceReturnLine(sold, -1000, itemId(60), 1);
    if (!back.ok) throw new Error('setup');
    const result = priceOrder({ kind: 'return', module: 'test', lines: [{ type: 'returned', line: back.line }] }, ctx);
    if (!result.ok) throw new Error('setup');
    const originals = new Map([[sold.itemId, sold]]);
    expect(verifyPricedOrder(result.order, { chargeKeys, originals })).toEqual({ ok: true });
    expect(verifyPricedOrder(result.order, { chargeKeys })).toMatchObject({
      ok: 'unverifiable',
      reason: 'original_line_missing',
    });
    const inflated = tamper(result.order, (o) => {
      (o.lines[0] as { lineSubtotal: number }).lineSubtotal -= 1;
    });
    expect(verifyPricedOrder(inflated, { chargeKeys, originals }).ok).toBe(false);
  });

  it('is unverifiable for a pricing version it does not know', () => {
    const order = tamper(priced(), (o) => {
      (o as { pricingVersion: number }).pricingVersion = 99;
    });
    expect(verifyPricedOrder(order, { chargeKeys })).toMatchObject({
      ok: 'unverifiable',
      reason: 'pricing_version_unknown',
    });
  });

  it('reports a pricing issue the stored order breaks, such as an oversized line discount', () => {
    const order = tamper(priced(), (o) => {
      const row = o.discounts.find((d) => d.scope === 'line') as { kind: string; value: number };
      row.kind = 'fixed';
      row.value = 10_000_000;
    });
    expect(verifyPricedOrder(order, { chargeKeys })).toMatchObject({
      ok: false,
      differences: [{ path: 'order', actual: 'discount_exceeds_line' }],
    });
  });
});

describe('verifyPricedOrder: rows as the database hands them back (AC-13)', () => {
  it('passes the same order with its lines, tax rows and discounts in any order', () => {
    const order = priced();
    const shuffled = {
      ...order,
      lines: order.lines.toReversed().map((l) => ({ ...l, taxes: l.taxes.toReversed() })),
      discounts: order.discounts.toReversed(),
    };
    expect(verifyPricedOrder(shuffled, { chargeKeys })).toEqual({ ok: true });
  });

  it('passes several line discounts stored out of line order', () => {
    const lines = [1, 2, 3].map((n) => item(n, 1000 * n, 1000, { discounts: [fixed(n)] }));
    const result = priceOrder(sale(lines), ctx);
    if (!result.ok) throw new Error('setup');
    const [a, b, c] = result.order.discounts;
    const shuffled = { ...result.order, discounts: [b!, c!, a!] };
    expect(verifyPricedOrder(shuffled, { chargeKeys })).toEqual({ ok: true });
  });

  it('passes a picked and approved discount, keeping its ID and approver', () => {
    const approved = { ...percent(1000), discountId: uuid(80) as never, approvedByUserId: uuid(81) as never };
    const input = sale([item(1, 1000, 1000, { discounts: [approved] })], { orderDiscounts: [approved] });
    const result = priceOrder(input, ctx);
    if (!result.ok) throw new Error('setup');
    expect(result.order.discounts).toMatchObject([
      { scope: 'line', discountId: uuid(80), approvedByUserId: uuid(81) },
      { scope: 'order', discountId: uuid(80), approvedByUserId: uuid(81) },
    ]);
    expect(verifyPricedOrder(result.order, { chargeKeys })).toEqual({ ok: true });
  });
});

describe('verifyPricedOrder: what a tampered order reports (AC-13)', () => {
  const differences = (order: PricedOrder) => {
    const result = verifyPricedOrder(order, { chargeKeys });
    if (result.ok !== false) throw new Error(`expected differences, got ${JSON.stringify(result)}`);
    return result.differences;
  };

  it('names a changed text field on a charge line', () => {
    const order = tamper(priced(), (o) => {
      (o.lines.find((l) => l.chargeKey) as { unit: string }).unit = 'kg';
    });
    expect(differences(order)).toEqual([{ path: 'lines[lineNo=4].unit', expected: 'each', actual: 'kg' }]);
  });

  it('names a sale line that claims to be a return', () => {
    const order = tamper(priced(), (o) => {
      (o.lines[0] as { originalItemId?: string }).originalItemId = uuid(90);
    });
    expect(differences(order)).toEqual([{ path: 'lines[lineNo=1].originalItemId', expected: null, actual: uuid(90) }]);
  });

  it('names a voided flag set on a charge line', () => {
    const order = tamper(priced(), (o) => {
      (o.lines.find((l) => l.chargeKey) as { voided: boolean }).voided = true;
    });
    expect(differences(order)).toEqual([{ path: 'lines[lineNo=4].voided', expected: false, actual: true }]);
  });

  it('refuses a negative line that names no original', () => {
    const order = tamper(priced(), (o) => {
      (o.lines[2] as { quantityMilli: number }).quantityMilli = -1500;
    });
    expect(differences(order)).toEqual([
      { path: 'order', expected: 'no pricing issues', actual: 'quantity_not_positive' },
    ]);
  });

  it('names a discount amount by its place, and a second line discount as an extra row', () => {
    const changed = tamper(priced(), (o) => {
      (o.discounts[1] as { amount: number }).amount += 1;
    });
    expect(differences(changed)).toEqual([{ path: 'discounts[1].amount', expected: 700, actual: 701 }]);

    const extra = { ...priced(), discounts: [...priced().discounts, priced().discounts[0]!] };
    expect(differences(extra)).toContainEqual({ path: 'discounts[3]', expected: null, actual: 'present' });
  });

  it('refuses a return of more than the original line held', () => {
    const sold = priced().lines[0]!;
    const back = priceReturnLine(sold, -2000, itemId(60), 1);
    if (!back.ok) throw new Error('setup');
    const made = priceOrder({ kind: 'return', module: 'test', lines: [{ type: 'returned', line: back.line }] }, ctx);
    if (!made.ok) throw new Error('setup');
    const originals = new Map([[sold.itemId as string, sold]]);
    const order = tamper(made.order, (o) => {
      (o.lines[0] as { quantityMilli: number }).quantityMilli = -2001;
    });
    expect(verifyPricedOrder(order, { chargeKeys, originals })).toMatchObject({
      ok: false,
      differences: expect.arrayContaining([
        { path: 'lines[lineNo=1]', expected: 'a valid return of its original line', actual: 'return_quantity_invalid' },
      ]),
    });
  });
});

describe('verifyPricedOrder: a missing original hides nothing else (AC-13)', () => {
  /** An exchange: a new line 1, and lines 2 and 3 returned from an order not at hand. */
  function exchange(): PricedOrder {
    const sold = priced().lines[0]!;
    const lines = [2, 3].map((lineNo) => {
      const back = priceReturnLine(sold, -700, itemId(60 + lineNo), lineNo);
      if (!back.ok) throw new Error('setup');
      return { type: 'returned' as const, line: back.line };
    });
    const result = priceOrder(sale([item(1, 50_000, 1000, { taxes: [VAT_ADDED] }), ...lines]), ctx);
    if (!result.ok) throw new Error('setup');
    return result.order;
  }

  it('is unverifiable when nothing else is wrong, and names every line it could not check', () => {
    const result = verifyPricedOrder(exchange(), { chargeKeys });
    expect(result).toMatchObject({ ok: 'unverifiable', reason: 'original_line_missing' });
    expect(result).toHaveProperty('detail', expect.stringMatching(/line 2 .*line 3 /));
  });

  it('reports a forged amount on another line, and only that', () => {
    const order = tamper(exchange(), (o) => {
      (o.lines[0] as { lineTotal: number }).lineTotal -= 40_000;
      (o as { total: number }).total -= 40_000;
    });
    const result = verifyPricedOrder(order, { chargeKeys });
    expect(result).toMatchObject({ ok: false });
    expect(result).toHaveProperty('differences', [
      { path: 'lines[lineNo=1].lineTotal', expected: 53_750, actual: 13_750 },
      { path: 'total', expected: exchange().total, actual: exchange().total - 40_000 },
    ]);
  });

  it('reports order totals that do not add up', () => {
    const order = tamper(exchange(), (o) => {
      (o as { taxTotal: number }).taxTotal += 1;
    });
    expect(verifyPricedOrder(order, { chargeKeys })).toMatchObject({ ok: false, differences: [{ path: 'taxTotal' }] });
  });

  it('reports a returned line whose own tax and total do not follow from its amounts', () => {
    const order = tamper(exchange(), (o) => {
      const line = o.lines[1] as { lineTotal: number; lineTax: number; taxes: { amount: number }[] };
      line.taxes[0]!.amount -= 500;
      line.lineTax -= 500;
      line.lineTotal -= 500;
      const totals = o as { taxTotal: number; total: number };
      totals.taxTotal -= 500;
      totals.total -= 500;
    });
    const result = verifyPricedOrder(order, { chargeKeys });
    expect(result).toMatchObject({ ok: false });
    expect(result).toHaveProperty(
      'differences',
      expect.arrayContaining([
        expect.objectContaining({ path: 'lines[lineNo=2].lineTax' }),
        expect.objectContaining({ path: 'lines[lineNo=2].lineTotal' }),
      ]),
    );
  });

  it('still rechecks a returned line whose original is at hand beside one whose original is not', () => {
    const sold = priced().lines[0]!;
    const order = tamper(exchange(), (o) => {
      (o.lines[2] as { originalItemId: string }).originalItemId = uuid(91);
      (o.lines[1] as { lineSubtotal: number }).lineSubtotal -= 5;
    });
    const originals = new Map([[sold.itemId as string, sold]]);
    const result = verifyPricedOrder(order, { chargeKeys, originals });
    expect(result).toHaveProperty(
      'differences',
      expect.arrayContaining([expect.objectContaining({ path: 'lines[lineNo=2].lineSubtotal' })]),
    );
  });
});

describe('verifyPricedOrder: return orders hold returned lines only (AC-10, AC-13)', () => {
  it('refuses a charge line that was not returned, even when the totals add up', () => {
    const sold = priced();
    const original = sold.lines[0]!;
    const charge = sold.lines.find((l) => l.chargeKey !== undefined)!;
    const made = priceReturnLine(original, -1000, itemId(50), 1);
    if (!made.ok) throw new Error('expected a returned line');
    const result = priceOrder({ kind: 'return', module: 'test', lines: [{ type: 'returned', line: made.line }] }, ctx);
    if (!result.ok) throw new Error('expected a return order');
    const { order } = result;
    const options = { chargeKeys, originals: new Map([[original.itemId as string, original]]) };
    expect(verifyPricedOrder(order, options)).toEqual({ ok: true });

    const forged = {
      ...order,
      lines: [...order.lines, charge],
      subtotal: order.subtotal + charge.lineSubtotal,
      taxTotal: order.taxTotal + charge.lineTax,
      total: order.total + charge.lineTotal,
    } as PricedOrder;
    expect(verifyPricedOrder(forged, options)).toEqual({
      ok: false,
      differences: [{ path: 'order', expected: 'no pricing issues', actual: 'return_line_not_negative' }],
    });
  });
});

describe('toPricedOrder', () => {
  it('maps stored rows back to the priced order they came from', () => {
    const order = priced();
    const rows: StoredOrderRows = {
      order: {
        kind: order.kind,
        pricingVersion: order.pricingVersion,
        subtotal: order.subtotal,
        discountTotal: order.discountTotal,
        taxTotal: order.taxTotal,
        total: order.total,
      },
      items: order.lines.map((l) => ({
        id: l.itemId,
        lineNo: l.lineNo,
        unitPrice: l.unitPrice,
        quantityMilli: l.quantityMilli,
        unit: l.unit,
        lineSubtotal: l.lineSubtotal,
        lineDiscount: l.lineDiscount,
        lineTax: l.lineTax,
        lineTotal: l.lineTotal,
        chargeKey: l.chargeKey ?? null,
        productName: l.chargeName ?? 'Product',
        originalItemId: l.originalItemId ?? null,
        voidedAt: l.voided ? '2026-12-24T10:00:00.000Z' : null,
      })),
      modifiers: order.lines.flatMap((l) => l.modifiers.map((m) => ({ ...m, orderItemId: l.itemId }))),
      taxes: order.lines.flatMap((l) => l.taxes.map((t) => ({ ...t, orderItemId: l.itemId }))),
      discounts: order.discounts.map((d) => ({
        orderItemId: d.lineNo === undefined ? null : (order.lines.find((l) => l.lineNo === d.lineNo)?.itemId ?? null),
        discountId: d.discountId ?? null,
        name: d.name,
        kind: d.kind,
        value: d.value,
        amount: d.amount,
        position: d.position,
        approvedByUserId: d.approvedByUserId ?? null,
      })),
    };
    const mapped = toPricedOrder(rows);
    expect(mapped).toEqual(order);
    expect(verifyPricedOrder(mapped, { chargeKeys })).toEqual({ ok: true });
  });

  it('throws on a discount pointing at a line not on the order', () => {
    const rows: StoredOrderRows = {
      order: { kind: 'sale', pricingVersion: 1, subtotal: 0, discountTotal: 0, taxTotal: 0, total: 0 },
      items: [],
      modifiers: [],
      taxes: [],
      discounts: [
        {
          orderItemId: uuid(5),
          discountId: null,
          name: 'x',
          kind: 'fixed',
          value: 1,
          amount: 0,
          position: 0,
          approvedByUserId: null,
        },
      ],
    };
    expect(() => toPricedOrder(rows)).toThrow('not on the order');
  });
});
