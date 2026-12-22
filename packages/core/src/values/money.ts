import { z } from 'zod';
import { contract } from '../contracts/registry.js';
import { ValueError } from './errors.js';

/** Money in integer minor units (kobo for NGN). Signed, always a safe integer, never a float. */
export const moneySchema = contract(z.int().brand<'Money'>(), {
  id: 'Money',
  boundary: 'value',
  rust: 'crate::Money',
});
export type Money = z.infer<typeof moneySchema>;

/** Money that may not be negative (unit prices, tendered cash). */
export const nonNegativeMoneySchema = contract(z.int().min(0).brand<'NonNegativeMoney'>(), {
  id: 'NonNegativeMoney',
  boundary: 'value',
  rust: 'crate::NonNegativeMoney',
});
export type NonNegativeMoney = z.infer<typeof nonNegativeMoneySchema>;

function checkSafe(minor: number): number {
  if (!Number.isSafeInteger(minor)) {
    throw new ValueError('money_out_of_range', `money must be a safe integer of minor units, got ${minor}`);
  }
  return minor;
}

/** Builds a Money from a whole number of minor units; throws a ValueError when it is not a safe integer. */
export function money(minor: number): Money {
  return checkSafe(minor) as Money;
}

/** Builds a NonNegativeMoney; throws a ValueError when negative or not a safe integer. */
export function nonNegativeMoney(minor: number): NonNegativeMoney {
  if (checkSafe(minor) < 0) {
    throw new ValueError('money_negative', `money must not be negative, got ${minor}`);
  }
  return minor as NonNegativeMoney;
}

/** Adds two amounts; throws a ValueError when the sum leaves the safe integer range. */
export function addMoney(a: Money, b: Money): Money {
  return money(a + b);
}

/** Subtracts `b` from `a`; throws a ValueError when the result leaves the safe integer range. */
export function subtractMoney(a: Money, b: Money): Money {
  return money(a - b);
}

/** Negates an amount (a refund of a sale line, say). */
export function negateMoney(a: Money): Money {
  const minor: number = a;
  return money(minor === 0 ? 0 : -minor);
}
