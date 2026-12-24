// Whole number money math for pricing (spec 0006). Every product, division and rounding runs on bigint; only
// final amounts become numbers, through `toSafeNumber`, so no float ever touches an amount.
import { ValueError } from '../values/errors.js';
import type { BasisPoints } from '../values/basis-points.js';
import { money, type Money } from '../values/money.js';

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** 10000 basis points, as a bigint. */
export const BP_SCALE = 10_000n;

/**
 * Divides `num` by `den` and rounds half away from zero: 0.5 goes to 1, -0.5 goes to -1, so a return line is
 * the exact negative of its sale line. `den` must be positive.
 */
export function roundHalfAwayFromZero(num: bigint, den: bigint): bigint {
  if (den <= 0n) throw new ValueError('rounding_denominator_invalid', 'the denominator must be positive');
  const negative = num < 0n;
  const size = negative ? -num : num;
  const quotient = size / den;
  const rounded = (size % den) * 2n >= den ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

/** Is a bigint amount inside the safe integer range JavaScript represents exactly? */
export function isSafeAmount(value: bigint): boolean {
  return value <= MAX_SAFE && value >= -MAX_SAFE;
}

/** Converts a bigint inside the safe range to a number; throws a ValueError outside it. */
export function toSafeNumber(value: bigint): number {
  if (!isSafeAmount(value)) {
    throw new ValueError('money_out_of_range', `amount ${value} is outside the safe integer range`);
  }
  return Number(value);
}

/** `amount × bp / 10000`, rounded half away from zero. For a charge step's percentage, say. */
export function percentOf(amount: Money, bp: BasisPoints): Money {
  return money(toSafeNumber(roundHalfAwayFromZero(BigInt(amount) * BigInt(bp), BP_SCALE)));
}

/** The sign of a bigint: -1n, 0n or 1n. */
export function signOf(value: bigint): bigint {
  return value > 0n ? 1n : value < 0n ? -1n : 0n;
}

/** The size of a bigint (its absolute value). */
export function sizeOf(value: bigint): bigint {
  return value < 0n ? -value : value;
}
