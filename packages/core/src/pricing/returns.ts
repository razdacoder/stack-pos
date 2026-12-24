import { orderItemIdSchema, type OrderItemId } from '../values/ids.js';
import { issue, type PricingIssue } from './issues.js';
import { taxRows } from './lines.js';
import { isSafeAmount, roundHalfAwayFromZero, sizeOf, toSafeNumber } from './rounding.js';
import { pricedLineSchema, type PricedLine } from './schemas.js';

/** The outcome of `priceReturnLine`. */
export type ReturnLineResult = { ok: true; line: PricedLine } | { ok: false; issues: PricingIssue[] };

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Prices the return of part or all of a sold line (spec 0006, AC-10). With `f = returnQuantityMilli /
 * original.quantityMilli` (negative): the subtotal and each modifier scale and round once, the base is what is
 * left, the discount scales and is capped in size at the subtotal, and the tax rows are worked out again from the
 * original snapshots with the AC-6 rule. The line carries `originalItemId`, the original charge key and name, and a
 * lump `lineDiscount` with no discount row.
 */
export function priceReturnLine(
  original: PricedLine,
  returnQuantityMilli: number,
  itemId: OrderItemId,
  lineNo: number,
): ReturnLineResult {
  const rq = returnQuantityMilli;
  if (
    !Number.isSafeInteger(rq) ||
    rq >= 0 ||
    original.quantityMilli <= 0 ||
    -rq > original.quantityMilli ||
    !Number.isInteger(lineNo) ||
    lineNo < 1
  ) {
    return {
      ok: false,
      issues: [issue('return_quantity_invalid', 'return a negative quantity no larger than the sold quantity', lineNo)],
    };
  }
  if (!orderItemIdSchema.safeParse(itemId).success || !Number.isSafeInteger(lineNo)) {
    return { ok: false, issues: [issue('input_invalid', 'the item ID or line number is malformed')] };
  }
  const numerator = BigInt(rq);
  const denominator = BigInt(original.quantityMilli);
  const scale = (amount: number): bigint => roundHalfAwayFromZero(BigInt(amount) * numerator, denominator);

  const subtotal = scale(original.lineSubtotal);
  const modifiers = original.modifiers.map((m) => ({ ...m, scaled: scale(m.amount) }));
  let discount = scale(original.lineDiscount);
  if (sizeOf(discount) > sizeOf(subtotal)) discount = subtotal;
  const taxable = subtotal - discount;
  const tax = taxRows(taxable, original.taxes);

  const amounts = [subtotal, discount, tax.lineTax, taxable + tax.exclusive, ...modifiers.map((m) => m.scaled)];
  if (!amounts.every(isSafeAmount)) {
    return { ok: false, issues: [issue('money_out_of_range', 'a returned amount is outside the safe range', lineNo)] };
  }

  const raw = {
    itemId,
    lineNo,
    unitPrice: original.unitPrice,
    quantityMilli: rq,
    unit: original.unit,
    lineSubtotal: toSafeNumber(subtotal),
    lineDiscount: toSafeNumber(discount),
    lineTax: toSafeNumber(tax.lineTax),
    lineTotal: toSafeNumber(taxable + tax.exclusive),
    ...(original.chargeKey === undefined ? {} : { chargeKey: original.chargeKey }),
    ...(original.chargeName === undefined ? {} : { chargeName: original.chargeName }),
    originalItemId: original.itemId,
    voided: false,
    modifiers: modifiers.map(({ scaled, ...m }) => ({ ...m, amount: toSafeNumber(scaled) })),
    taxes: tax.rows
      .map(({ tax: t, amount }) => ({
        taxRateId: t.taxRateId,
        name: t.name,
        rateBp: t.rateBp,
        inclusive: t.inclusive,
        amount: toSafeNumber(amount),
      }))
      .toSorted((a, b) => byString(a.taxRateId, b.taxRateId)),
  };
  return { ok: true, line: pricedLineSchema.parse(raw) };
}
