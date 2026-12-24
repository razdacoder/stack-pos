import { z } from 'zod';
import { nonNegativeMoneySchema } from '../values/money.js';
import type { StrategyResult } from './schemas.js';

/** Key of a module strategy or charge: `<module key>.<name>`, also the `order_items.charge_key` pattern. */
export const PRICING_KEY = /^[a-z][a-z0-9_]{1,30}\.[a-z][a-z0-9_]{1,30}$/;

/** What a strategy or charge step sees besides its input: the owning module's effective settings for the branch. */
export interface StrategyContext {
  readonly settings: Readonly<Record<string, unknown>>;
}

/**
 * Turns catalog data plus module settings into a unit price, quantity and unit (spec 0006, AC-8). Pure: no I/O.
 * The engine parses `strategyInput` with `input`, and parses the result, so a float or a negative price is refused.
 */
export interface PricingStrategy<I extends z.ZodType = z.ZodType> {
  /** `unit` in core; `<module>.<name>` in a module. */
  readonly key: string;
  readonly input: I;
  resolve(input: z.output<I>, ctx: StrategyContext): StrategyResult;
}

/** Declares a strategy (a module lists it in its `pricingStrategies` slot). */
export function defineStrategy<I extends z.ZodType>(strategy: PricingStrategy<I>): PricingStrategy<I> {
  return Object.freeze(strategy);
}

/** Core's strategy: the price and quantity come straight from the cart. `unit` defaults to `each`. */
export const unitStrategy = defineStrategy({
  key: 'unit',
  input: z.object({
    unitPrice: nonNegativeMoneySchema,
    quantityMilli: z.int(),
    unit: z.string().min(1).default('each'),
  }),
  resolve: (input) => ({ unitPrice: input.unitPrice, quantityMilli: input.quantityMilli, unit: input.unit }),
});
