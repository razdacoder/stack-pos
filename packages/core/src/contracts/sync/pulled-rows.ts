// One contract per table a till downloads (spec 0008, *Pull*). Property names are the camelCase of the server's
// columns; a null column is left out. An API test fails when one differs from `pullColumns` in packages/db.
import { z } from 'zod';
import { basisPointsSchema } from '../../values/basis-points.js';
import { currencyCodeSchema } from '../../values/currency.js';
import {
  branchIdSchema,
  businessIdSchema,
  categoryIdSchema,
  customerIdSchema,
  discountIdSchema,
  modifierGroupIdSchema,
  modifierIdSchema,
  moduleSettingIdSchema,
  orderDiscountIdSchema,
  orderIdSchema,
  orderItemIdSchema,
  orderItemModifierIdSchema,
  orderItemTaxIdSchema,
  paymentIdSchema,
  paymentProviderIdSchema,
  productIdSchema,
  roleIdSchema,
  shiftIdSchema,
  taxRateIdSchema,
  tillIdSchema,
  userIdSchema,
  variantIdSchema,
} from '../../values/ids.js';
import { moneySchema, nonNegativeMoneySchema } from '../../values/money.js';
import { quantityMilliSchema } from '../../values/quantity.js';
import { timestampSchema } from '../../values/timestamp.js';
import { contract } from '../registry.js';

const text = z.string();
const at = timestampSchema;

/** Registers the row contract of one pulled table. */
function pulled<S extends z.ZodRawShape>(id: string, shape: S) {
  return contract(z.object(shape), { id, boundary: 'sync' });
}

export const pulledBusinessSchema = pulled('PulledBusiness', {
  id: businessIdSchema,
  singleton: z.boolean(),
  name: text,
  primaryModule: text,
  currencyCode: currencyCodeSchema,
  currencyMinorUnitDigits: z.int().min(0),
  currencyLockedAt: at.optional(),
  timezone: text,
  pullEpoch: text,
  locale: text,
  brandAccent: text.optional(),
  logoKey: text.optional(),
  logoMime: text.optional(),
  logoWidth: z.int().min(1).optional(),
  logoHeight: z.int().min(1).optional(),
  logoSizeBytes: z.int().min(1).optional(),
});

export const pulledBranchSchema = pulled('PulledBranch', {
  id: branchIdSchema,
  name: text,
  code: text,
  address: text.optional(),
  phoneNumber: text.optional(),
  timezone: text.optional(),
  receiptFooter: text.optional(),
  archivedAt: at.optional(),
});

export const pulledModuleSettingSchema = pulled('PulledModuleSetting', {
  id: moduleSettingIdSchema,
  module: text,
  branchId: branchIdSchema.optional(),
  enabled: z.boolean(),
  settings: z.unknown(),
});

export const pulledRoleSchema = pulled('PulledRole', {
  id: roleIdSchema,
  key: text,
  name: text,
  permissions: z.array(z.string()),
  isSystem: z.boolean(),
  archivedAt: at.optional(),
});

/** Never carries an email or a password hash. `pinHash` only for people who can work at the till's branch. */
export const pulledUserSchema = pulled('PulledUser', {
  id: userIdSchema,
  roleId: roleIdSchema,
  name: text,
  pinHash: text.optional(),
  archivedAt: at.optional(),
});

export const pulledUserBranchSchema = pulled('PulledUserBranch', {
  userId: userIdSchema,
  branchId: branchIdSchema,
  removedAt: at.optional(),
});

export const pulledCategorySchema = pulled('PulledCategory', {
  id: categoryIdSchema,
  parentId: categoryIdSchema.optional(),
  name: text,
  sortOrder: z.int(),
  archivedAt: at.optional(),
});

export const pulledProductSchema = pulled('PulledProduct', {
  id: productIdSchema,
  categoryId: categoryIdSchema.optional(),
  name: text,
  description: text.optional(),
  module: text.optional(),
  trackStock: z.boolean(),
  archivedAt: at.optional(),
});

export const pulledVariantSchema = pulled('PulledVariant', {
  id: variantIdSchema,
  productId: productIdSchema,
  name: text.optional(),
  sku: text.optional(),
  barcode: text.optional(),
  price: nonNegativeMoneySchema,
  costPrice: nonNegativeMoneySchema.optional(),
  unit: text,
  isDefault: z.boolean(),
  sortOrder: z.int(),
  archivedAt: at.optional(),
});

export const pulledBranchVariantSchema = pulled('PulledBranchVariant', {
  branchId: branchIdSchema,
  variantId: variantIdSchema,
  priceOverride: nonNegativeMoneySchema.optional(),
  available: z.boolean(),
  removedAt: at.optional(),
});

export const pulledTaxRateSchema = pulled('PulledTaxRate', {
  id: taxRateIdSchema,
  name: text,
  rateBp: basisPointsSchema,
  inclusive: z.boolean(),
  archivedAt: at.optional(),
});

export const pulledProductTaxRateSchema = pulled('PulledProductTaxRate', {
  productId: productIdSchema,
  taxRateId: taxRateIdSchema,
  removedAt: at.optional(),
});

export const pulledModifierGroupSchema = pulled('PulledModifierGroup', {
  id: modifierGroupIdSchema,
  name: text,
  minSelect: z.int().min(0),
  maxSelect: z.int().min(0).optional(),
  archivedAt: at.optional(),
});

export const pulledModifierSchema = pulled('PulledModifier', {
  id: modifierIdSchema,
  groupId: modifierGroupIdSchema,
  name: text,
  price: nonNegativeMoneySchema,
  sortOrder: z.int(),
  archivedAt: at.optional(),
});

export const pulledProductModifierGroupSchema = pulled('PulledProductModifierGroup', {
  productId: productIdSchema,
  groupId: modifierGroupIdSchema,
  sortOrder: z.int(),
  removedAt: at.optional(),
});

export const pulledDiscountSchema = pulled('PulledDiscount', {
  id: discountIdSchema,
  name: text,
  kind: text,
  value: z.int().min(1),
  scope: text,
  requiresApproval: z.boolean(),
  archivedAt: at.optional(),
});

/** Never carries a provider's secrets. */
export const pulledPaymentProviderSchema = pulled('PulledPaymentProvider', {
  id: paymentProviderIdSchema,
  key: text,
  kind: text,
  name: text,
  enabled: z.boolean(),
  config: z.unknown(),
  archivedAt: at.optional(),
});

export const pulledCustomerSchema = pulled('PulledCustomer', {
  id: customerIdSchema,
  name: text.optional(),
  phoneE164: text.optional(),
  email: text.optional(),
  note: text.optional(),
  notifyOptIn: z.boolean(),
  creditBalance: moneySchema,
  mergedIntoId: customerIdSchema.optional(),
  erasedAt: at.optional(),
});

/** `tillCode` is joined from `tills`, which is never pulled, so any till can print any order's number. */
export const pulledOrderSchema = pulled('PulledOrder', {
  id: orderIdSchema,
  kind: text,
  module: text,
  status: text,
  branchId: branchIdSchema,
  tillId: tillIdSchema,
  tillCode: text,
  shiftId: shiftIdSchema.optional(),
  userId: userIdSchema,
  customerId: customerIdSchema.optional(),
  orderSeq: z.int().min(1),
  invoiceSeries: text.optional(),
  invoiceNo: z.int().min(1).optional(),
  businessDate: text.optional(),
  originalOrderId: orderIdSchema.optional(),
  subtotal: moneySchema,
  discountTotal: moneySchema,
  taxTotal: moneySchema,
  total: moneySchema,
  pricingVersion: z.int().min(1),
  paidTotal: moneySchema,
  note: text.optional(),
  occurredAt: at,
  completedAt: at.optional(),
  voidedAt: at.optional(),
  voidedByUserId: userIdSchema.optional(),
  heldByTillId: tillIdSchema.optional(),
  revision: z.int().min(1),
});

export const pulledOrderItemSchema = pulled('PulledOrderItem', {
  id: orderItemIdSchema,
  orderId: orderIdSchema,
  lineNo: z.int().min(1),
  variantId: variantIdSchema.optional(),
  productId: productIdSchema.optional(),
  categoryId: categoryIdSchema.optional(),
  originalItemId: orderItemIdSchema.optional(),
  productName: text,
  variantName: text.optional(),
  sku: text.optional(),
  unit: text,
  unitPrice: nonNegativeMoneySchema,
  quantityMilli: quantityMilliSchema,
  lineSubtotal: moneySchema,
  lineDiscount: moneySchema,
  lineTax: moneySchema,
  lineTotal: moneySchema,
  chargeKey: text.optional(),
  note: text.optional(),
  voidedAt: at.optional(),
  voidedByUserId: userIdSchema.optional(),
});

export const pulledOrderItemModifierSchema = pulled('PulledOrderItemModifier', {
  id: orderItemModifierIdSchema,
  orderItemId: orderItemIdSchema,
  modifierId: modifierIdSchema,
  groupName: text,
  name: text,
  unitPrice: nonNegativeMoneySchema,
  quantityMilli: quantityMilliSchema,
  amount: moneySchema,
  removedAt: at.optional(),
});

export const pulledOrderItemTaxSchema = pulled('PulledOrderItemTax', {
  id: orderItemTaxIdSchema,
  orderItemId: orderItemIdSchema,
  taxRateId: taxRateIdSchema,
  name: text,
  rateBp: basisPointsSchema,
  inclusive: z.boolean(),
  amount: moneySchema,
  removedAt: at.optional(),
});

export const pulledOrderDiscountSchema = pulled('PulledOrderDiscount', {
  id: orderDiscountIdSchema,
  orderId: orderIdSchema,
  orderItemId: orderItemIdSchema.optional(),
  discountId: discountIdSchema.optional(),
  name: text,
  kind: text,
  value: z.int().min(1),
  amount: moneySchema,
  position: z.int().min(0),
  approvedByUserId: userIdSchema.optional(),
  removedAt: at.optional(),
});

export const pulledPaymentSchema = pulled('PulledPayment', {
  id: paymentIdSchema,
  orderId: orderIdSchema,
  shiftId: shiftIdSchema.optional(),
  method: text,
  providerId: paymentProviderIdSchema.optional(),
  providerRef: text.optional(),
  manualRef: text.optional(),
  amount: moneySchema,
  refundOfPaymentId: paymentIdSchema.optional(),
  tendered: nonNegativeMoneySchema.optional(),
  changeGiven: nonNegativeMoneySchema.optional(),
  status: text,
  userId: userIdSchema.optional(),
  approvedByUserId: userIdSchema.optional(),
  tillId: tillIdSchema.optional(),
  occurredAt: at,
});

/** Every table a till downloads, by its server name, in the order a pull sends them. */
export const pulledTables = {
  business: pulledBusinessSchema,
  branches: pulledBranchSchema,
  module_settings: pulledModuleSettingSchema,
  roles: pulledRoleSchema,
  users: pulledUserSchema,
  user_branches: pulledUserBranchSchema,
  categories: pulledCategorySchema,
  products: pulledProductSchema,
  variants: pulledVariantSchema,
  branch_variants: pulledBranchVariantSchema,
  tax_rates: pulledTaxRateSchema,
  product_tax_rates: pulledProductTaxRateSchema,
  modifier_groups: pulledModifierGroupSchema,
  modifiers: pulledModifierSchema,
  product_modifier_groups: pulledProductModifierGroupSchema,
  discounts: pulledDiscountSchema,
  payment_providers: pulledPaymentProviderSchema,
  customers: pulledCustomerSchema,
  orders: pulledOrderSchema,
  order_items: pulledOrderItemSchema,
  order_item_modifiers: pulledOrderItemModifierSchema,
  order_item_taxes: pulledOrderItemTaxSchema,
  order_discounts: pulledOrderDiscountSchema,
  payments: pulledPaymentSchema,
} as const satisfies Record<string, z.ZodObject>;
export type PulledTable = keyof typeof pulledTables;
