import { z } from 'zod';
import { contract } from '../contracts/registry.js';
import { ValueError } from './errors.js';

/**
 * A quantity in thousandths (1000 = one unit, 1234 = 1.234 kg). Never zero, always a safe integer.
 * Sale lines are positive, return lines negative (spec 0003, *Money signs and identities*).
 */
export const quantityMilliSchema = contract(
  z
    .int()
    .refine((value) => value !== 0, { message: 'quantity must not be zero' })
    .brand<'QuantityMilli'>(),
  { id: 'QuantityMilli', boundary: 'value', rust: 'crate::QuantityMilli' },
);
export type QuantityMilli = z.infer<typeof quantityMilliSchema>;

/** Builds a QuantityMilli; throws a ValueError when zero or not a safe integer. */
export function quantityMilli(value: number): QuantityMilli {
  if (!Number.isSafeInteger(value)) {
    throw new ValueError('quantity_out_of_range', `quantity must be a safe integer of thousandths, got ${value}`);
  }
  if (value === 0) throw new ValueError('quantity_zero', 'quantity must not be zero');
  return value as QuantityMilli;
}
