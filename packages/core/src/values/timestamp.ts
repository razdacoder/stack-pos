import { z } from 'zod';
import { contract } from '../contracts/registry.js';

/** An instant on the wire: RFC 3339 UTC with exactly 3 fraction digits and `Z`, e.g. `2026-12-21T10:15:30.123Z`. */
export const timestampSchema = contract(
  z.iso
    .datetime({ precision: 3 })
    .refine((value) => !value.startsWith('0000-'), 'year 0000 is not a valid timestamp')
    .brand<'Timestamp'>(),
  {
    id: 'Timestamp',
    boundary: 'value',
    rust: 'crate::Timestamp',
  },
);
export type Timestamp = z.infer<typeof timestampSchema>;

/** Formats a Date as a Timestamp (`toISOString` already gives the wire format). */
export function toTimestamp(date: Date): Timestamp {
  return timestampSchema.parse(date.toISOString());
}

/** The current instant as a Timestamp. */
export function nowTimestamp(): Timestamp {
  return toTimestamp(new Date());
}
