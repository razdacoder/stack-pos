import { describe, expect, it } from 'vitest';
import { baseAmount, lineDiscountAmount, modifierAmount, taxRows } from './lines.js';

const tax = (taxRateId: string, rateBp: number, inclusive: boolean) => ({
  taxRateId,
  name: taxRateId,
  rateBp,
  inclusive,
});

describe('line amounts (AC-3)', () => {
  it('rounds the base once from a fractional quantity', () => {
    expect(baseAmount(150_000n, 1234n)).toBe(185_100n);
    expect(baseAmount(333n, 1500n)).toBe(500n); // 499.5 → 500
    expect(baseAmount(333n, -1500n)).toBe(-500n);
  });

  it('charges a modifier per unit of the line', () => {
    const cheese = { modifierId: 'm', groupName: 'g', name: 'Cheese', unitPrice: 30_000, quantityMilli: 1000 };
    expect(modifierAmount(cheese, 2000n)).toBe(60_000n);
    expect(modifierAmount({ ...cheese, quantityMilli: 2000 }, 1500n)).toBe(90_000n);
    expect(modifierAmount({ ...cheese, unitPrice: 1 }, 1500n)).toBe(2n); // 1.5 → 2
  });
});

describe('line discounts (AC-4)', () => {
  it('takes a percent of the subtotal and a fixed amount for the whole line', () => {
    expect(lineDiscountAmount(1005n, { name: 'p', kind: 'percent', value: 1000 })).toBe(101n); // 100.5 → 101
    expect(lineDiscountAmount(1000n, { name: 'f', kind: 'fixed', value: 300 })).toBe(300n);
    expect(lineDiscountAmount(1000n, { name: 'f', kind: 'fixed', value: 1000 })).toBe(1000n);
  });

  it('refuses a fixed discount larger than the line instead of capping it', () => {
    expect(lineDiscountAmount(300n, { name: 'f', kind: 'fixed', value: 500 })).toBeUndefined();
    expect(lineDiscountAmount(0n, { name: 'f', kind: 'fixed', value: 1 })).toBeUndefined();
  });
});

describe('tax rows (AC-6)', () => {
  it('adds an exclusive tax on top', () => {
    expect(taxRows(300_000n, [tax('vat', 750, false)])).toMatchObject({ lineTax: 22_500n, exclusive: 22_500n });
    expect(taxRows(333n, [tax('vat', 750, false)]).lineTax).toBe(25n); // 24.975 → 25
  });

  it('takes an inclusive tax out of the price', () => {
    expect(taxRows(322_500n, [tax('vat', 750, true)])).toMatchObject({ lineTax: 22_500n, exclusive: 0n });
  });

  it('charges an added tax beside an included one on the base without the included tax', () => {
    const result = taxRows(10_750n, [tax('vat', 750, true), tax('consumption', 500, false)]);
    expect(result.rows.map((r) => r.amount)).toEqual([750n, 500n]);
    expect(result).toMatchObject({ lineTax: 1250n, exclusive: 500n });
  });

  it('puts several added taxes side by side, never tax on tax', () => {
    const result = taxRows(10_000n, [tax('vat', 750, false), tax('consumption', 500, false)]);
    expect(result.rows.map((r) => r.amount)).toEqual([750n, 500n]);
  });

  it('gives a 0 row for a rate of 0, and works on negative amounts', () => {
    expect(taxRows(10_000n, [tax('zero', 0, false)]).rows[0]?.amount).toBe(0n);
    expect(taxRows(-333n, [tax('vat', 750, false)]).lineTax).toBe(-25n);
  });
});
