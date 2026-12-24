import type { z } from 'zod';
import type { Money } from '../values/money.js';
import type { ChargeResult, PricedLine, TaxSnapshot } from './schemas.js';
import type { StrategyContext } from './strategies.js';

/** What a charge step sees: the priced item lines of the order (not voided), and the tax rates to pick from. */
export interface ChargeView {
  readonly lines: readonly PricedLine[];
  /** Σ (lineSubtotal - lineDiscount) of those lines: the discounted item total, before any added tax. */
  readonly itemsNet: Money;
  /** Σ lineTotal of those lines. */
  readonly itemsTotal: Money;
  /** Active tax rates; a step picks its own by ID from its settings. */
  readonly taxRates: readonly TaxSnapshot[];
}

/**
 * An order level charge a module adds (a service charge, a delivery fee), priced as an ordinary line marked with
 * `chargeKey` (spec 0006, AC-9). Runs only on `sale` orders of its own module. Returns no line or one.
 */
export interface ChargeStep<O extends z.ZodType = z.ZodType> {
  /** `<module>.<name>`; becomes `order_items.charge_key`. */
  readonly key: string;
  /** Schema for `chargeOptions[key]`; must parse `undefined` (no choice made). */
  readonly options: O;
  compute(view: ChargeView, options: z.output<O>, ctx: StrategyContext): ChargeResult | undefined;
}

/** Declares a charge step (a module lists it in its `charges` slot). Throws when `options` refuses `undefined`. */
export function defineCharge<O extends z.ZodType>(charge: ChargeStep<O>): ChargeStep<O> {
  if (!charge.options.safeParse(undefined).success) {
    throw new Error(`Charge ${charge.key}: options must parse undefined (make the schema optional or defaulted)`);
  }
  return Object.freeze(charge);
}
