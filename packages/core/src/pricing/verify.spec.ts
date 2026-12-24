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
