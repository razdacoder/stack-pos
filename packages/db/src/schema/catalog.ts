// Catalog: categories, products, variants, taxes, modifiers and discounts (spec 0003, Catalog).
import type { CategoryId, ProductId, TaxRateId, VariantId } from '@stackpos/core';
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
