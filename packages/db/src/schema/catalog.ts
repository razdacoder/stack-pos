// Catalog: categories, products, variants, taxes, modifiers and discounts (spec 0003, Catalog).
import type {
  BranchId,
  CategoryId,
  DiscountId,
  ModifierGroupId,
  ModifierId,
  ProductId,
  TaxRateId,
  VariantId,
} from '@stackpos/core';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  archivedAt,
  counter,
  createdAt,
  fk,
  flag,
  nonNegative,
  nonNegativeMoney,
  pullableBase,
  removedAt,
  requiredText,
  rowVersion,
  rowVersionIndex,
  updatedAt,
  v7Check,
} from './columns.js';
import { branches } from './setup.js';

/** A catalog category; may nest under a parent. */
export const categories = pgTable(
  'categories',
  {
    ...pullableBase<CategoryId>(),
    parentId: fk<CategoryId>('parent_id', (): AnyPgColumn => categories.id),
    name: requiredText('name'),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: archivedAt(),
  },
  (t) => [
    v7Check('categories', t.id),
    rowVersionIndex('categories', t.rowVersion),
    index('categories_parent_id_idx').on(t.parentId),
  ],
);

/** A product. Prices live on its variants; every product has exactly one live default variant. */
export const products = pgTable(
  'products',
  {
    ...pullableBase<ProductId>(),
    categoryId: fk<CategoryId>('category_id', () => categories.id),
    name: requiredText('name'),
    description: text('description'),
    module: text('module'),
    trackStock: flag('track_stock', false),
    archivedAt: archivedAt(),
  },
  (t) => [
    v7Check('products', t.id),
    rowVersionIndex('products', t.rowVersion),
    index('products_category_id_idx').on(t.categoryId),
  ],
);

/** A sellable variant. `sku` and `barcode` are unique among live rows only, so they can be reused after archiving. */
export const variants = pgTable(
  'variants',
  {
    ...pullableBase<VariantId>(),
    productId: fk<ProductId>('product_id', () => products.id).notNull(),
    name: text('name'),
    sku: text('sku'),
    barcode: text('barcode'),
    price: nonNegativeMoney('price').notNull(),
    costPrice: nonNegativeMoney('cost_price'),
    unit: text('unit').notNull().default('each'),
    isDefault: boolean('is_default').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: archivedAt(),
  },
  (t) => [
    v7Check('variants', t.id),
    rowVersionIndex('variants', t.rowVersion),
    index('variants_product_id_idx').on(t.productId),
    uniqueIndex('variants_sku_live_key')
      .on(t.sku)
      .where(sql`${t.sku} IS NOT NULL AND ${t.archivedAt} IS NULL`),
    uniqueIndex('variants_barcode_live_key')
      .on(t.barcode)
      .where(sql`${t.barcode} IS NOT NULL AND ${t.archivedAt} IS NULL`),
    uniqueIndex('variants_default_live_key')
      .on(t.productId)
      .where(sql`${t.isDefault} AND ${t.archivedAt} IS NULL`),
    nonNegative('variants', 'price', t.price),
    nonNegative('variants', 'cost_price', t.costPrice),
  ],
);

/** A tax rate in basis points (750 = 7.5%), inclusive or exclusive of the price. */
export const taxRates = pgTable(
  'tax_rates',
  {
    ...pullableBase<TaxRateId>(),
    name: requiredText('name'),
    rateBp: integer('rate_bp').notNull(),
    inclusive: boolean('inclusive').notNull(),
    archivedAt: archivedAt(),
  },
  (t) => [
    v7Check('tax_rates', t.id),
    rowVersionIndex('tax_rates', t.rowVersion),
    check('tax_rates_rate_bp_check', sql`${t.rateBp} BETWEEN 0 AND 10000`),
  ],
);

/** Which tax rates apply to a product. */
export const productTaxRates = pgTable(
  'product_tax_rates',
  {
    productId: fk<ProductId>('product_id', () => products.id).notNull(),
    taxRateId: fk<TaxRateId>('tax_rate_id', () => taxRates.id).notNull(),
    removedAt: removedAt(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    primaryKey({ name: 'product_tax_rates_pkey', columns: [t.productId, t.taxRateId] }),
    index('product_tax_rates_tax_rate_id_idx').on(t.taxRateId),
    rowVersionIndex('product_tax_rates', t.rowVersion),
  ],
);

/** A branch's price override and availability for a variant. */
export const branchVariants = pgTable(
  'branch_variants',
  {
    branchId: fk<BranchId>('branch_id', () => branches.id).notNull(),
    variantId: fk<VariantId>('variant_id', () => variants.id).notNull(),
    priceOverride: nonNegativeMoney('price_override'),
    available: flag('available', true),
    removedAt: removedAt(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    primaryKey({ name: 'branch_variants_pkey', columns: [t.branchId, t.variantId] }),
    index('branch_variants_variant_id_idx').on(t.variantId),
    rowVersionIndex('branch_variants', t.rowVersion),
    nonNegative('branch_variants', 'price_override', t.priceOverride),
  ],
);

/** A group of modifiers with a selection range (`max_select` null = no limit). */
export const modifierGroups = pgTable(
  'modifier_groups',
  {
    ...pullableBase<ModifierGroupId>(),
    name: requiredText('name'),
    minSelect: integer('min_select').notNull().default(0),
    maxSelect: integer('max_select'),
    archivedAt: archivedAt(),
  },
  (t) => [
    v7Check('modifier_groups', t.id),
    rowVersionIndex('modifier_groups', t.rowVersion),
    check('modifier_groups_min_select_check', sql`${t.minSelect} >= 0`),
    check('modifier_groups_max_select_check', sql`${t.maxSelect} IS NULL OR ${t.maxSelect} >= ${t.minSelect}`),
  ],
);

/** One option in a modifier group, with its added price. */
export const modifiers = pgTable(
  'modifiers',
  {
    ...pullableBase<ModifierId>(),
    groupId: fk<ModifierGroupId>('group_id', () => modifierGroups.id).notNull(),
    name: requiredText('name'),
    price: nonNegativeMoney('price')
      .notNull()
      .default(sql`0`),
    sortOrder: integer('sort_order').notNull().default(0),
    archivedAt: archivedAt(),
  },
  (t) => [
    v7Check('modifiers', t.id),
    rowVersionIndex('modifiers', t.rowVersion),
    index('modifiers_group_id_idx').on(t.groupId),
    nonNegative('modifiers', 'price', t.price),
  ],
);

/** Which modifier groups a product offers, in order. */
export const productModifierGroups = pgTable(
  'product_modifier_groups',
  {
    productId: fk<ProductId>('product_id', () => products.id).notNull(),
    groupId: fk<ModifierGroupId>('group_id', () => modifierGroups.id).notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    removedAt: removedAt(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    rowVersion: rowVersion(),
  },
  (t) => [
    primaryKey({ name: 'product_modifier_groups_pkey', columns: [t.productId, t.groupId] }),
    index('product_modifier_groups_group_id_idx').on(t.groupId),
    rowVersionIndex('product_modifier_groups', t.rowVersion),
  ],
);

/** A reusable discount: `percent` (value in basis points) or `fixed` (value in minor units), per line or order. */
export const discounts = pgTable(
  'discounts',
  {
    ...pullableBase<DiscountId>(),
    name: requiredText('name'),
    kind: requiredText('kind'),
    value: counter('value').notNull(),
    scope: requiredText('scope'),
    requiresApproval: flag('requires_approval', false),
    archivedAt: archivedAt(),
  },
  (t) => [
    v7Check('discounts', t.id),
    rowVersionIndex('discounts', t.rowVersion),
    check('discounts_value_check', sql`${t.value} > 0`),
    check('discounts_percent_value_check', sql`${t.kind} <> 'percent' OR ${t.value} <= 10000`),
  ],
);
