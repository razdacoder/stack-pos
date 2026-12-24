// The pricing engine's shapes (spec 0006, *Data model sketch*). The outputs are registered contracts (boundary
// `common`) so the Tauri command and the sync push reuse one shape; the inputs stay in TypeScript because they
// carry `unknown` strategy input and charge options.
import { z } from 'zod';
import { contract } from '../contracts/registry.js';
import { basisPointsSchema, MAX_BASIS_POINTS } from '../values/basis-points.js';
import {
  discountIdSchema,
  modifierIdSchema,
  orderItemIdSchema,
  taxRateIdSchema,
  userIdSchema,
  type DiscountId,
  type ModifierId,
  type OrderItemId,
  type TaxRateId,
  type UserId,
} from '../values/ids.js';
import { moneySchema, nonNegativeMoneySchema, type NonNegativeMoney } from '../values/money.js';
import { quantityMilliSchema } from '../values/quantity.js';

const lineNoSchema = z.int().min(1);

/** A tax applied to a priced line: the rate's snapshot plus the amount. Maps to `order_item_taxes`. */
export const pricedTaxSchema = contract(
  z.object({
    taxRateId: taxRateIdSchema,
    name: z.string(),
    rateBp: basisPointsSchema,
    inclusive: z.boolean(),
    amount: moneySchema,
  }),
  { id: 'PricedTax', boundary: 'common' },
);
export type PricedTax = z.infer<typeof pricedTaxSchema>;

/** A modifier on a priced line, charged per unit of the line. Maps to `order_item_modifiers`. */
export const pricedModifierSchema = contract(
  z.object({
    modifierId: modifierIdSchema,
    groupName: z.string(),
    name: z.string(),
    unitPrice: nonNegativeMoneySchema,
    quantityMilli: quantityMilliSchema,
    amount: moneySchema,
  }),
  { id: 'PricedModifier', boundary: 'common' },
);
export type PricedModifier = z.infer<typeof pricedModifierSchema>;

/**
 * One priced order line. Maps to `order_items`: `voided` is `voided_at IS NOT NULL`, `chargeName` goes to
 * `product_name` on a charge line. The base amount is `lineSubtotal - Σ modifier amounts`.
 */
export const pricedLineSchema = contract(
  z.object({
    itemId: orderItemIdSchema,
    lineNo: lineNoSchema,
    unitPrice: nonNegativeMoneySchema,
    quantityMilli: quantityMilliSchema,
    unit: z.string(),
    lineSubtotal: moneySchema,
    lineDiscount: moneySchema,
    lineTax: moneySchema,
    lineTotal: moneySchema,
    chargeKey: z.string().optional(),
    chargeName: z.string().optional(),
    originalItemId: orderItemIdSchema.optional(),
    voided: z.boolean(),
    modifiers: z.array(pricedModifierSchema),
    taxes: z.array(pricedTaxSchema),
  }),
  { id: 'PricedLine', boundary: 'common' },
);
export type PricedLine = z.infer<typeof pricedLineSchema>;

/** A discount as applied. Maps to `order_discounts` (`order_item_id` from `lineNo`, null for order scope). */
export const pricedDiscountSchema = contract(
  z.object({
    scope: z.enum(['line', 'order']).meta({ title: 'PricedDiscountScope' }),
    position: z.int().min(0),
    lineNo: lineNoSchema.optional(),
    discountId: discountIdSchema.optional(),
    name: z.string(),
    kind: z.enum(['percent', 'fixed']).meta({ title: 'PricedDiscountKind' }),
    value: z.int().min(1),
    amount: moneySchema,
    approvedByUserId: userIdSchema.optional(),
  }),
  { id: 'PricedDiscount', boundary: 'common' },
);
export type PricedDiscount = z.infer<typeof pricedDiscountSchema>;

/** A fully priced order: lines by `lineNo`, line discounts by `lineNo` then order discounts by `position`. */
export const pricedOrderSchema = contract(
  z.object({
    pricingVersion: z.int().min(1),
    kind: z.enum(['sale', 'return']).meta({ title: 'PricedOrderKind' }),
    lines: z.array(pricedLineSchema),
    discounts: z.array(pricedDiscountSchema),
    subtotal: moneySchema,
    discountTotal: moneySchema,
    taxTotal: moneySchema,
    total: moneySchema,
  }),
  { id: 'PricedOrder', boundary: 'common' },
);
export type PricedOrder = z.infer<typeof pricedOrderSchema>;

export type OrderKind = PricedOrder['kind'];
export type DiscountKind = PricedDiscount['kind'];

// ---------------------------------------------------------------------------------------------------------------
// Inputs (TypeScript only)

/** A tax rate snapshot for a line, from `product_tax_rates` joined to `tax_rates`. */
export interface TaxSnapshot {
  taxRateId: TaxRateId;
  name: string;
  rateBp: number;
  inclusive: boolean;
}

/** A modifier picked on a line. `quantityMilli` is per unit of the line (default 1000). */
export interface ModifierInput {
  modifierId: ModifierId;
  groupName: string;
  name: string;
  unitPrice: number;
  quantityMilli?: number;
}

/** A discount as typed or picked: `value` is basis points for `percent`, minor units for `fixed`. */
export interface DiscountInput {
  /** Absent for a manual discount. */
  discountId?: DiscountId;
  name: string;
  kind: DiscountKind;
  value: number;
  approvedByUserId?: UserId;
}

/** An item line before pricing: the strategy turns `strategyInput` into a unit price and quantity. */
export interface ItemLineInput {
  type: 'item';
  itemId: OrderItemId;
  lineNo: number;
  /** `unit` (core) or `<module>.<name>`. */
  strategy: string;
  strategyInput: unknown;
  modifiers?: readonly ModifierInput[];
  taxes?: readonly TaxSnapshot[];
  /** At most one; a second gives `multiple_line_discounts`. */
  discounts?: readonly DiscountInput[];
  voided?: boolean;
}

/** A line made by `priceReturnLine`, passed through as priced. */
export interface ReturnedLineInput {
  type: 'returned';
  line: PricedLine;
}

export type LineInput = ItemLineInput | ReturnedLineInput;

/** A charge line already stored on the order, so its ID and number stay stable across pricing calls. */
export interface ChargeLineRef {
  chargeKey: string;
  itemId: OrderItemId;
  lineNo: number;
  /** A discount the cashier tried on the charge line; any gives `line_discount_on_charge`. */
  discounts?: readonly DiscountInput[];
}

/** Everything `priceOrder` needs from the cart. */
export interface PricingInput {
  kind: OrderKind;
  /** The order's owning module (`orders.module`); only its charge steps run. */
  module: string;
  lines: readonly LineInput[];
  /** Order discounts in application order; their index becomes `position`. */
  orderDiscounts?: readonly DiscountInput[];
  /** Per charge key options, each parsed by that charge's own schema. */
  chargeOptions?: Readonly<Record<string, unknown>>;
  chargeLines?: readonly ChargeLineRef[];
}

const objectList = z.array(z.looseObject({}));

/**
 * The outer shape of a `PricingInput`: a known kind, and lists that hold objects. `priceOrder` checks it first, so
 * the steps after it can read any field; they check the fields themselves and report each with its own issue code.
 */
export const pricingInputShapeSchema = z.looseObject({
  kind: pricedOrderSchema.shape.kind,
  lines: z.array(
    z.looseObject({
      modifiers: objectList.nullish(),
      taxes: objectList.nullish(),
      discounts: objectList.nullish(),
    }),
  ),
  orderDiscounts: objectList.nullish(),
  chargeLines: objectList.nullish(),
});

/** What a strategy returns; parsed by the engine (a float or a negative price is refused). */
export const strategyResultSchema = z.object({
  unitPrice: nonNegativeMoneySchema,
  /** Checked positive by the engine, so a negative one reports `quantity_not_positive`. */
  quantityMilli: z.int(),
  unit: z.string().min(1),
});
export interface StrategyResult {
  unitPrice: NonNegativeMoney | number;
  quantityMilli: number;
  unit: string;
}

/** Input validation for the parts the engine reads directly (not strategy owned). */
export const taxSnapshotSchema = z.object({
  taxRateId: taxRateIdSchema,
  name: z.string(),
  rateBp: z.int().min(0).max(MAX_BASIS_POINTS),
  inclusive: z.boolean(),
});

export const modifierInputSchema = z.object({
  modifierId: modifierIdSchema,
  groupName: z.string(),
  name: z.string(),
  unitPrice: nonNegativeMoneySchema,
  quantityMilli: z.int().min(1).default(1000),
});

export const discountInputSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('percent'),
    discountId: discountIdSchema.optional(),
    name: z.string(),
    value: z.int().min(1).max(MAX_BASIS_POINTS),
    approvedByUserId: userIdSchema.optional(),
  }),
  z.object({
    kind: z.literal('fixed'),
    discountId: discountIdSchema.optional(),
    name: z.string(),
    value: z.int().min(1),
    approvedByUserId: userIdSchema.optional(),
  }),
]);

/** What a charge step returns; parsed by the engine. */
export const chargeResultSchema = z.object({
  chargeKey: z.string(),
  name: z.string().min(1),
  amount: nonNegativeMoneySchema,
  taxes: z.array(taxSnapshotSchema),
});
export interface ChargeResult {
  chargeKey: string;
  name: string;
  amount: NonNegativeMoney | number;
  taxes: readonly TaxSnapshot[];
}
