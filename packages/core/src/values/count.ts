import { z } from 'zod';
import { contract } from '../contracts/registry.js';
import { ValueError } from './errors.js';

/** A count or counter: an integer from 0 to 2^53 − 1, so both languages hold it exactly (spec 0002). */
export const safeCountSchema = contract(z.int().min(0).brand<'SafeCount'>(), {
  id: 'SafeCount',
  boundary: 'value',
  rust: 'crate::SafeCount',
});
export type SafeCount = z.infer<typeof safeCountSchema>;

/** Builds a SafeCount; throws a ValueError when negative or not a safe integer. */
export function safeCount(value: number): SafeCount {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ValueError('count_out_of_range', `a count must be a safe integer of 0 or more, got ${value}`);
  }
  return value as SafeCount;
}
