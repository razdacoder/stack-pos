import { z } from 'zod';
import { contract } from '../contracts/registry.js';

/** ISO 4217 currency code, three uppercase letters (NGN). */
export const currencyCodeSchema = contract(
  z
    .string()
    .regex(/^[A-Z]{3}$/)
    .brand<'CurrencyCode'>(),
  { id: 'CurrencyCode', boundary: 'value', rust: 'crate::CurrencyCode' },
);
export type CurrencyCode = z.infer<typeof currencyCodeSchema>;

/** A deployment's currency: its code and how many minor unit digits it has (NGN: 2). */
export const currencySchema = contract(z.object({ code: currencyCodeSchema, minorUnitDigits: z.int().min(0).max(4) }), {
  id: 'Currency',
  boundary: 'value',
  rust: 'crate::Currency',
});
export type Currency = z.infer<typeof currencySchema>;
