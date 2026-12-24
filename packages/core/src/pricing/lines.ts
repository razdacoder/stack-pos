// Per line money math (spec 0006, AC-3, AC-4, AC-6). Pure bigint; callers convert at the end.
import { BP_SCALE, roundHalfAwayFromZero, signOf, sizeOf } from './rounding.js';
import type { DiscountKind } from './schemas.js';

/** A tax snapshot after validation. */
export interface ParsedTax {
  readonly taxRateId: string;
  readonly name: string;
  readonly rateBp: number;
  readonly inclusive: boolean;
}

/** A discount after validation. */
export interface ParsedDiscount {
  readonly discountId?: string;
  readonly name: string;
  readonly kind: DiscountKind;
  readonly value: number;
  readonly approvedByUserId?: string;
}

/** A modifier after validation. */
export interface ParsedModifier {
  readonly modifierId: string;
  readonly groupName: string;
  readonly name: string;
  readonly unitPrice: number;
  readonly quantityMilli: number;
}

/** `round(unit_price × quantity_milli / 1000)`. */
export function baseAmount(unitPrice: bigint, quantityMilli: bigint): bigint {
  return roundHalfAwayFromZero(unitPrice * quantityMilli, 1000n);
}

/** `round(modifier price × modifier quantity × line quantity / 1_000_000)`: charged per unit of the line. */
export function modifierAmount(modifier: ParsedModifier, lineQuantityMilli: bigint): bigint {
  return roundHalfAwayFromZero(
    BigInt(modifier.unitPrice) * BigInt(modifier.quantityMilli) * lineQuantityMilli,
    1_000_000n,
  );
}

/**
 * A line discount's amount, with the subtotal's sign. Percent: `round(subtotal × p / 10000)`. Fixed: the value
 * for the whole line. Returns `undefined` when a fixed discount is larger than the subtotal (never capped).
 */
export function lineDiscountAmount(subtotal: bigint, discount: ParsedDiscount): bigint | undefined {
  if (discount.kind === 'percent') return roundHalfAwayFromZero(subtotal * BigInt(discount.value), BP_SCALE);
  const value = BigInt(discount.value);
  if (value > sizeOf(subtotal)) return undefined;
  return signOf(subtotal) * value;
}

/** The tax rows of a line and their sums. */
export interface TaxResult {
  readonly rows: readonly { readonly tax: ParsedTax; readonly amount: bigint }[];
  readonly lineTax: bigint;
  /** Σ added (exclusive) rows: what `line_total` adds on top of `T`. */
  readonly exclusive: bigint;
}

/**
 * Tax on the discounted amount `T` (AC-6). With `R` the sum of the inclusive rates, every row (included or
 * added) is `round(T × rate / (10000 + R))`: included taxes come out of `T`, added taxes are charged on what is
 * left. Taxes sit side by side; none is charged on another.
 */
export function taxRows(taxable: bigint, taxes: readonly ParsedTax[]): TaxResult {
  const inclusiveRate = taxes.reduce((sum, t) => (t.inclusive ? sum + BigInt(t.rateBp) : sum), 0n);
  const den = BP_SCALE + inclusiveRate;
  let lineTax = 0n;
  let exclusive = 0n;
  const rows = taxes.map((tax) => {
    const amount = roundHalfAwayFromZero(taxable * BigInt(tax.rateBp), den);
    lineTax += amount;
    if (!tax.inclusive) exclusive += amount;
    return { tax, amount };
  });
  return { rows, lineTax, exclusive };
}
