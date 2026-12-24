// Shared test helpers for the pricing specs (not built into dist).
import { z } from 'zod';
import { defineModule, type ModuleDefinition } from '../modules/definition.js';
import { resolveModuleState } from '../modules/state.js';
import { orderItemIdSchema, taxRateIdSchema, type OrderItemId, type TaxRateId } from '../values/ids.js';
import { defineCharge } from './charges.js';
import { buildPricingContext, type PricingContext } from './context.js';
import { percentOf } from './rounding.js';
import type { DiscountInput, ItemLineInput, PricingInput, TaxSnapshot } from './schemas.js';
import { basisPoints } from '../values/basis-points.js';
import { defineStrategy } from './strategies.js';

/** A deterministic UUIDv7 from a small number. */
export function uuid(n: number): string {
  return `01890a5d-ac96-774b-bcce-${n.toString(16).padStart(12, '0')}`;
}
export const itemId = (n: number): OrderItemId => orderItemIdSchema.parse(uuid(1000 + n));
export const taxId = (n: number): TaxRateId => taxRateIdSchema.parse(uuid(2000 + n));

export const VAT_ADDED: TaxSnapshot = { taxRateId: taxId(1), name: 'VAT', rateBp: 750, inclusive: false };
export const VAT_INCLUDED: TaxSnapshot = { taxRateId: taxId(1), name: 'VAT', rateBp: 750, inclusive: true };
export const CONSUMPTION_ADDED: TaxSnapshot = {
  taxRateId: taxId(2),
  name: 'Consumption tax',
  rateBp: 500,
  inclusive: false,
};

/** A `unit` strategy item line. */
export function item(
  lineNo: number,
  unitPrice: number,
  quantityMilli: number,
  extra: Partial<Omit<ItemLineInput, 'type' | 'lineNo'>> = {},
): ItemLineInput {
  return {
    type: 'item',
    itemId: itemId(lineNo),
    lineNo,
    strategy: 'unit',
    strategyInput: { unitPrice, quantityMilli },
    ...extra,
  };
}

export const percent = (value: number, name = 'Percent off'): DiscountInput => ({ name, kind: 'percent', value });
export const fixed = (value: number, name = 'Amount off'): DiscountInput => ({ name, kind: 'fixed', value });

export function sale(lines: PricingInput['lines'], extra: Partial<PricingInput> = {}): PricingInput {
  return { kind: 'sale', module: 'test', lines, ...extra };
}

/**
 * A test module `test` with a per kg strategy (price per kg from settings or input) and a service charge step
 * (settings `serviceChargeBp`, VAT on top, off when `chargeOptions['test.service_charge'] === 'takeaway'`).
 */
export const testModule: ModuleDefinition = defineModule({
  key: 'test',
  name: 'Test',
  vocabulary: [],
  settings: z.object({ serviceChargeBp: z.int().min(0).max(10000).default(1000) }),
  permissions: [],
  guards: [],
  pricingStrategies: [
    defineStrategy({
      key: 'test.per_kg',
      input: z.object({ pricePerKg: z.int().min(0), grams: z.int() }),
      resolve: (input) => ({ unitPrice: input.pricePerKg, quantityMilli: input.grams, unit: 'kg' }),
    }),
    defineStrategy({
      key: 'test.float',
      input: z.object({}),
      resolve: () => ({ unitPrice: 10.5, quantityMilli: 1000, unit: 'each' }),
    }),
    defineStrategy({
      key: 'test.throws',
      input: z.object({}),
      resolve: () => {
        throw new Error('boom');
      },
    }),
  ],
  charges: [
    defineCharge({
      key: 'test.service_charge',
      options: z.enum(['dine_in', 'takeaway']).default('dine_in'),
      compute: (view, option, ctx) => {
        if (option === 'takeaway' || view.lines.length === 0) return undefined;
        const bp = basisPoints(Number(ctx.settings['serviceChargeBp']));
        const vat = view.taxRates.find((t) => t.taxRateId === VAT_ADDED.taxRateId);
        return {
          chargeKey: 'test.service_charge',
          name: 'Service charge',
          amount: percentOf(view.itemsNet, bp),
          taxes: vat ? [vat] : [],
        };
      },
    }),
  ],
});

/** A second module, `other`, with a charge that must not run on `test` orders. */
export const otherModule: ModuleDefinition = defineModule({
  key: 'other',
  name: 'Other',
  vocabulary: [],
  settings: z.object({}),
  permissions: [],
  guards: [],
  charges: [
    defineCharge({
      key: 'other.delivery',
      options: z.undefined().optional(),
      compute: () => ({ chargeKey: 'other.delivery', name: 'Delivery', amount: 50000, taxes: [] }),
    }),
  ],
});

/** A context with core only (no modules), as the golden corpus uses. */
export function coreContext(): PricingContext {
  return context([], []);
}

let nextCharge = 0;

/** A context with the given modules enabled for branch `uuid(1)`. */
export function context(modules: readonly ModuleDefinition[], enabled: readonly string[] = ['test', 'other']) {
  const state = resolveModuleState({
    knownKeys: modules.map((m) => m.key),
    primaryModule: null,
    rows: enabled.map((module) => ({ module, branchId: null, enabled: true, settings: {} })),
    gate: () => true,
    definitions: modules,
  });
  nextCharge = 0;
  return buildPricingContext({
    modules,
    state,
    branchId: uuid(1),
    taxRates: [VAT_ADDED, CONSUMPTION_ADDED],
    newItemId: () => itemId(900 + nextCharge++),
  });
}
