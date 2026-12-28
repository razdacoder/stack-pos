// Products over REST (spec 0009, API surface). A product here is its row plus its one default variant.
import { z } from 'zod';
import { nameSchema } from '../setup/schemas.js';
import { productIdSchema, taxRateIdSchema } from '../values/ids.js';
import { nonNegativeMoneySchema } from '../values/money.js';

export const MAX_PRODUCT_NAME_LENGTH = 120;
export const MAX_SKU_LENGTH = 64;

/** One tax rate the product form offers. */
export const taxRateViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  rateBp: z.int(),
  inclusive: z.boolean(),
});
export type TaxRateView = z.infer<typeof taxRateViewSchema>;

/** `GET /api/v1/tax-rates`. */
export const taxRatesResponseSchema = z.object({ taxRates: z.array(taxRateViewSchema) });
export type TaxRatesResponse = z.infer<typeof taxRatesResponseSchema>;

export const productViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Minor units. */
  price: z.int(),
  sku: z.string().nullable(),
  taxRate: taxRateViewSchema.nullable(),
  /** Changes with every save. A save sends the version it started from. */
  version: z.string(),
});
export type ProductView = z.infer<typeof productViewSchema>;

/** `GET /api/v1/products`: live products by name. */
export const productsResponseSchema = z.object({
  products: z.array(productViewSchema),
  nextCursor: z.string().optional(),
});
export type ProductsResponse = z.infer<typeof productsResponseSchema>;

const productFields = {
  name: nameSchema(MAX_PRODUCT_NAME_LENGTH),
  price: nonNegativeMoneySchema.refine((price) => price > 0, 'Enter a price above zero'),
  sku: z
    .string()
    .trim()
    .max(MAX_SKU_LENGTH, `Use at most ${MAX_SKU_LENGTH} characters`)
    .nullish()
    .transform((sku) => (sku ? sku : null)),
  taxRateId: taxRateIdSchema.nullish().transform((id) => id ?? null),
};

/** `POST /api/v1/products`. The form makes `id`, so sending twice adds one product. */
export const productCreateSchema = z.object({ id: productIdSchema, ...productFields });
export type ProductCreate = z.infer<typeof productCreateSchema>;

/** A product's version: a Postgres transaction ID, as text. */
const versionSchema = z.string().regex(/^[0-9]{1,20}$/);

/** `PUT /api/v1/products/:id`: the whole form. */
export const productUpdateSchema = z.object({ version: versionSchema, ...productFields });
export type ProductUpdate = z.infer<typeof productUpdateSchema>;

/** `POST /api/v1/products/:id/archive`. */
export const productArchiveSchema = z.object({ version: versionSchema });
export type ProductArchive = z.infer<typeof productArchiveSchema>;

/** `GET /api/v1/products` query. */
export const productQuerySchema = z.object({
  search: z.string().trim().max(MAX_PRODUCT_NAME_LENGTH).optional(),
  cursor: z.string().max(1000).optional(),
});
export type ProductQuery = z.infer<typeof productQuerySchema>;

export const catalogErrorCodes = {
  productMissing: 'product_missing',
  productChanged: 'product_changed',
  skuTaken: 'sku_taken',
  taxRateUnknown: 'tax_rate_unknown',
  alreadyAdded: 'already_added',
  cursorInvalid: 'cursor_invalid',
} as const;
