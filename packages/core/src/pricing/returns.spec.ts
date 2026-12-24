import { describe, expect, it } from 'vitest';
import { priceOrder } from './price-order.js';
import { priceReturnLine } from './returns.js';
import {
  CONSUMPTION_ADDED,
  VAT_ADDED,
  coreContext,
  fixed,
  item,
  itemId,
  percent,
  sale,
  uuid,
} from './pricing.spec-helpers.js';
import type { PricedLine } from './schemas.js';

const cheese = { modifierId: uuid(77) as never, groupName: 'Extras', name: 'Cheese', unitPrice: 333 };

function soldLine(): PricedLine {
  const result = priceOrder(
    sale([item(1, 1001, 3000, { taxes: [VAT_ADDED], modifiers: [cheese], discounts: [fixed(500)] })], {
      orderDiscounts: [percent(1000)],
    }),
    coreContext(),
  );
  if (!result.ok || !result.order.lines[0]) throw new Error('setup failed');
  return result.order.lines[0];
}

function returned(original: PricedLine, quantity: number): PricedLine {
  const result = priceReturnLine(original, quantity, itemId(50), 2);
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.line;
}

describe('priceReturnLine (AC-10)', () => {
  it('returns a full line as its exact negative', () => {
    const original = soldLine();
    const line = returned(original, -3000);
    expect(line).toMatchObject({
      itemId: itemId(50),
      lineNo: 2,
      originalItemId: original.itemId,
      quantityMilli: -3000,
      lineSubtotal: 0 - original.lineSubtotal,
      lineDiscount: 0 - original.lineDiscount,
      lineTax: 0 - original.lineTax,
      lineTotal: 0 - original.lineTotal,
    });
    expect(line.modifiers[0]?.amount).toBe(0 - (original.modifiers[0]?.amount ?? 0));
  });

  it('scales a partial return, recomputes tax and keeps the identities', () => {
    const original = soldLine();
    const line = returned(original, -1000);
    const net = line.lineSubtotal - line.lineDiscount;
    const tax = line.taxes.reduce((sum, t) => sum + t.amount, 0);
    expect(line.lineSubtotal).toBe(Math.round(original.lineSubtotal / -3)); // no .5 here
    expect(line.lineTax).toBe(tax);
    expect(line.lineTotal).toBe(net + tax);
    expect(line.taxes[0]?.amount).toBe(Math.round((net * 750) / 10_000));
    expect(Math.abs(line.lineDiscount)).toBeLessThanOrEqual(Math.abs(line.lineSubtotal));
  });

  it('carries a charge line key and name', () => {
    const charge: PricedLine = {
      ...soldLine(),
      chargeKey: 'test.service_charge',
      chargeName: 'Service charge',
      modifiers: [],
      quantityMilli: 1000 as never,
      lineSubtotal: 900 as never,
      lineDiscount: 0 as never,
      lineTax: 68 as never,
      lineTotal: 968 as never,
    };
    expect(returned(charge, -1000)).toMatchObject({
      chargeKey: 'test.service_charge',
      chargeName: 'Service charge',
      lineTotal: -968,
    });
  });

  it('lists tax rows by rate ID even when the stored original does not', () => {
    const taxes = [CONSUMPTION_ADDED, VAT_ADDED].map((t) => ({ ...t, amount: 0 })) as never;
    const line = returned({ ...soldLine(), taxes }, -1000);
    expect(line.taxes.map((t) => t.taxRateId)).toEqual([VAT_ADDED.taxRateId, CONSUMPTION_ADDED.taxRateId]);
  });

  it('refuses a return whose recomputed total leaves the safe range', () => {
    const huge: PricedLine = {
      ...soldLine(),
      modifiers: [],
      lineSubtotal: Number.MAX_SAFE_INTEGER as never,
      lineDiscount: 0 as never,
    };
    expect(priceReturnLine(huge, -3000, itemId(50), 2)).toMatchObject({
      ok: false,
      issues: [{ code: 'money_out_of_range', lineNo: 2 }],
    });
  });

  it.each([0, 1000, -3001, 1.5])('refuses a return quantity of %s', (quantity) => {
    const result = priceReturnLine(soldLine(), quantity, itemId(50), 2);
    expect(result).toMatchObject({ ok: false, issues: [{ code: 'return_quantity_invalid' }] });
  });

  it('property: a scaled discount never exceeds the scaled subtotal, and identities hold', () => {
    let state = 5;
    const next = () => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return state;
    };
    for (let i = 0; i < 1500; i += 1) {
      const sold = 1 + (next() % 9000);
      const price = next() % 5000;
      const subtotal = Math.round((price * sold) / 1000) + Math.round((3 * sold) / 1000);
      const discount = subtotal === 0 ? [] : [fixed(1 + (next() % subtotal))];
      const priced = priceOrder(
        sale([
          item(1, price, sold, { modifiers: [{ ...cheese, unitPrice: 3 }], discounts: discount, taxes: [VAT_ADDED] }),
        ]),
        coreContext(),
      );
      if (!priced.ok) continue;
      const original = priced.order.lines[0];
      if (!original) continue;
      const line = returned(original, -(1 + (next() % sold)));
      expect(Math.abs(line.lineDiscount) <= Math.abs(line.lineSubtotal)).toBe(true);
      const exclusive = line.taxes.filter((t) => !t.inclusive).reduce((sum, t) => sum + t.amount, 0);
      expect(line.lineTotal).toBe(line.lineSubtotal - line.lineDiscount + exclusive);
      for (const amount of [line.lineSubtotal, line.lineDiscount, line.lineTax, line.lineTotal]) {
        expect(amount <= 0).toBe(true);
      }
    }
  });
});

describe('priceReturnLine: malformed ID or line number', () => {
  it.each([
    ['item ID', 'nope', 1],
    ['line number', itemId(9), 2 ** 60],
  ])('reports a bad %s as an issue, not a throw', (_what, id, lineNo) => {
    const result = priceReturnLine(soldLine(), -1000, id as never, lineNo);
    expect(result).toMatchObject({ ok: false, issues: [{ code: 'input_invalid' }] });
  });
});

describe('return and exchange orders (AC-10)', () => {
  it('prices a return order from returned lines only', () => {
    const line = returned(soldLine(), -1000);
    const result = priceOrder({ kind: 'return', module: 'test', lines: [{ type: 'returned', line }] }, coreContext());
    expect(result).toMatchObject({ ok: true, order: { total: line.lineTotal, kind: 'return' } });
  });

  it('refuses an item line on a return order and an order discount on an exchange', () => {
    const line = returned(soldLine(), -1000);
    const ret = priceOrder({ kind: 'return', module: 'test', lines: [item(1, 100, 1000)] }, coreContext());
    expect(ret).toMatchObject({ ok: false, issues: [{ code: 'return_line_not_negative', lineNo: 1 }] });
    const exchange = priceOrder(
      sale([item(1, 5000, 1000), { type: 'returned', line }], { orderDiscounts: [percent(500)] }),
      coreContext(),
    );
    expect(exchange).toMatchObject({ ok: false, issues: [{ code: 'order_discount_on_exchange' }] });
    const fine = priceOrder(sale([item(1, 5000, 1000), { type: 'returned', line }]), coreContext());
    expect(fine).toMatchObject({ ok: true, order: { total: 5000 + line.lineTotal } });
  });
});
