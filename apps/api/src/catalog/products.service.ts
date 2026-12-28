import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  catalogErrorCodes,
  newId,
  productIdSchema,
  variantIdSchema,
  type ProductCreate,
  type ProductId,
  type ProductQuery,
  type ProductsResponse,
  type ProductUpdate,
  type ProductView,
  type TaxRateId,
  type TaxRatesResponse,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, asc, eq, gt, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { audit } from '../audit/audit.js';
import type { Database } from '../database/database.js';
import { violatedUnique } from '../database/unique-violation.js';
import { ApiError } from '../errors/api-error.js';
import { decodeCursor, encodeCursor } from '../http/cursor.js';
import type { Transaction } from '../module-system/event-bus.js';
import type { ChangeContext } from '../module-system/module-settings.service.js';

const PAGE_SIZE = 50;

const { products, variants, taxRates, productTaxRates } = schema;

const cursorPosition = z.tuple([z.string(), productIdSchema]);

/** Text to look for with `ILIKE`, with its wildcards taken literally. */
const containing = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

const missing = () => new ApiError(HttpStatus.NOT_FOUND, catalogErrorCodes.productMissing, 'No such product');

/** Products as the dashboard sees them: the row and its one live default variant (spec 0009, AC-11). */
@Injectable()
export class ProductsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Live rates by name. */
  async taxRates(): Promise<TaxRatesResponse> {
    const rows = await this.db
      .select({ id: taxRates.id, name: taxRates.name, rateBp: taxRates.rateBp, inclusive: taxRates.inclusive })
      .from(taxRates)
      .where(isNull(taxRates.archivedAt))
      .orderBy(asc(taxRates.name), asc(taxRates.id));
    return { taxRates: rows };
  }

  /** Live products by name, 50 at a time. */
  async list(query: ProductQuery): Promise<ProductsResponse> {
    const key = sql<string>`lower(${products.name})`;
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor, cursorPosition);
    const rows = await this.select(
      this.db,
      and(
        isNull(products.archivedAt),
        query.search
          ? or(ilike(products.name, containing(query.search)), ilike(variants.sku, containing(query.search)))
          : undefined,
        after && or(gt(key, after[0]), and(eq(key, after[0]), gt(products.id, after[1]))),
      ),
    )
      .orderBy(key, asc(products.id))
      .limit(PAGE_SIZE + 1);
    const page = rows.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    return {
      products: page.map(viewOf),
      ...(rows.length > PAGE_SIZE && last ? { nextCursor: encodeCursor([last.key, last.id]) } : {}),
    };
  }

  async get(id: string): Promise<ProductView> {
    const product = await this.find(this.db, parseId(id));
    if (!product) throw missing();
    return product;
  }

  async add(input: ProductCreate, context: ChangeContext): Promise<ProductView> {
    return this.saving(async (tx) => {
      await this.requireTaxRate(tx, input.taxRateId);
      const inserted = await tx
        .insert(products)
        .values({ id: input.id, name: input.name })
        .onConflictDoNothing({ target: products.id })
        .returning({ id: products.id });
      if (inserted.length === 0) {
        throw new ApiError(HttpStatus.CONFLICT, catalogErrorCodes.alreadyAdded, 'This product was already added');
      }
      await tx.insert(variants).values({
        id: newId(variantIdSchema),
        productId: input.id,
        sku: input.sku,
        price: input.price,
        isDefault: true,
      });
      await this.setTaxRate(tx, input.id, input.taxRateId);
      await audit(
        tx,
        'product.added',
        {
          entity: 'product',
          entityId: input.id,
          changes: { price: input.price, sku: input.sku, taxRateId: input.taxRateId },
        },
        context,
      );
      return this.require(tx, input.id);
    });
  }

  /** Saves the whole form, if nobody saved since it was opened (AC-12). */
  async update(id: string, input: ProductUpdate, context: ChangeContext): Promise<ProductView> {
    return this.saving(async (tx) => {
      const before = await this.lock(tx, parseId(id), input.version);
      if (input.taxRateId !== (before.taxRate?.id ?? null)) await this.requireTaxRate(tx, input.taxRateId);
      // The product row is written even when only the price changed: its version covers the whole form.
      await tx.update(products).set({ name: input.name, updatedAt: new Date() }).where(eq(products.id, before.id));
      await tx
        .update(variants)
        .set({ sku: input.sku, price: input.price })
        .where(and(eq(variants.productId, before.id), variants.isDefault, isNull(variants.archivedAt)));
      await this.setTaxRate(tx, before.id, input.taxRateId);
      await audit(
        tx,
        'product.changed',
        {
          entity: 'product',
          entityId: before.id,
          changes: {
            before: { price: before.price, sku: before.sku, taxRateId: before.taxRate?.id ?? null },
            after: { price: input.price, sku: input.sku, taxRateId: input.taxRateId },
          },
        },
        context,
      );
      return this.require(tx, before.id);
    });
  }

  /** Takes a product off the list and frees its SKU. Repeating it changes nothing. */
  async archive(id: string, version: string, context: ChangeContext): Promise<void> {
    await this.db.transaction(async (tx) => {
      const productId = parseId(id);
      const [row] = await tx
        .select({ archivedAt: products.archivedAt })
        .from(products)
        .where(eq(products.id, productId))
        .for('update');
      if (!row) throw missing();
      if (row.archivedAt !== null) return;
      await this.lock(tx, productId, version);
      const archivedAt = new Date();
      await tx.update(products).set({ archivedAt }).where(eq(products.id, productId));
      await tx
        .update(variants)
        .set({ archivedAt })
        .where(and(eq(variants.productId, productId), isNull(variants.archivedAt)));
      await audit(tx, 'product.archived', { entity: 'product', entityId: productId }, context);
    });
  }

  /** Runs a save, turning a taken SKU into its own answer. */
  private async saving<T>(run: (tx: Transaction) => Promise<T>): Promise<T> {
    try {
      return await this.db.transaction(run);
    } catch (error) {
      if (violatedUnique(error) === 'variants_sku_live_key') {
        throw new ApiError(HttpStatus.CONFLICT, catalogErrorCodes.skuTaken, 'Another product already uses this SKU');
      }
      throw error;
    }
  }

  /** Locks a live product at the version the form was opened with. */
  private async lock(tx: Transaction, id: ProductId, version: string) {
    await tx.select({ id: products.id }).from(products).where(eq(products.id, id)).for('update');
    const current = await this.find(tx, id);
    if (!current) throw missing();
    if (current.version !== version) {
      throw new ApiError(
        HttpStatus.CONFLICT,
        catalogErrorCodes.productChanged,
        'Someone changed this product after you opened it',
        { product: current },
      );
    }
    return { ...current, id };
  }

  private async requireTaxRate(tx: Transaction, id: TaxRateId | null): Promise<void> {
    if (id === null) return;
    const [rate] = await tx
      .select({ id: taxRates.id })
      .from(taxRates)
      .where(and(eq(taxRates.id, id), isNull(taxRates.archivedAt)));
    if (!rate) {
      throw new ApiError(HttpStatus.UNPROCESSABLE_ENTITY, catalogErrorCodes.taxRateUnknown, 'No such tax rate');
    }
  }

  /** Leaves the product with this one rate, or none. Rows are marked removed, never deleted, so tills hear of it. */
  private async setTaxRate(tx: Transaction, productId: ProductId, taxRateId: TaxRateId | null): Promise<void> {
    await tx
      .update(productTaxRates)
      .set({ removedAt: new Date() })
      .where(
        and(
          eq(productTaxRates.productId, productId),
          isNull(productTaxRates.removedAt),
          taxRateId === null ? undefined : sql`${productTaxRates.taxRateId} <> ${taxRateId}`,
        ),
      );
    if (taxRateId === null) return;
    await tx
      .insert(productTaxRates)
      .values({ productId, taxRateId })
      .onConflictDoUpdate({
        target: [productTaxRates.productId, productTaxRates.taxRateId],
        set: { removedAt: null },
        setWhere: sql`${productTaxRates.removedAt} IS NOT NULL`,
      });
  }

  private async require(tx: Transaction, id: ProductId): Promise<ProductView> {
    const product = await this.find(tx, id);
    if (!product) throw new Error(`product ${id} vanished while it was being saved`);
    return product;
  }

  private async find(db: Database | Transaction, id: ProductId): Promise<ProductView | undefined> {
    const [row] = await this.select(db, and(eq(products.id, id), isNull(products.archivedAt))).limit(1);
    return row && viewOf(row);
  }

  private select(db: Database | Transaction, where: SQL | undefined) {
    // One rate per product until feature 16; should a product hold more, the oldest shows.
    const rate = db
      .select({
        id: taxRates.id,
        name: taxRates.name,
        rateBp: taxRates.rateBp,
        inclusive: taxRates.inclusive,
      })
      .from(productTaxRates)
      .innerJoin(taxRates, eq(taxRates.id, productTaxRates.taxRateId))
      .where(and(eq(productTaxRates.productId, products.id), isNull(productTaxRates.removedAt)))
      .orderBy(asc(productTaxRates.createdAt), asc(taxRates.id))
      .limit(1)
      .as('rate');
    return db
      .select({
        id: products.id,
        name: products.name,
        key: sql<string>`lower(${products.name})`,
        version: sql<string>`${products.rowVersion}::text`,
        price: variants.price,
        sku: variants.sku,
        rate: { id: rate.id, name: rate.name, rateBp: rate.rateBp, inclusive: rate.inclusive },
      })
      .from(products)
      .innerJoin(variants, and(eq(variants.productId, products.id), variants.isDefault, isNull(variants.archivedAt)))
      .leftJoinLateral(rate, sql`true`)
      .where(where);
  }
}

function parseId(id: string): ProductId {
  const parsed = productIdSchema.safeParse(id);
  if (!parsed.success) throw missing();
  return parsed.data;
}

function viewOf(row: {
  id: ProductId;
  name: string;
  version: string;
  price: number;
  sku: string | null;
  rate: { id: TaxRateId; name: string; rateBp: number; inclusive: boolean } | null;
}): ProductView {
  return { id: row.id, name: row.name, price: row.price, sku: row.sku, taxRate: row.rate, version: row.version };
}
