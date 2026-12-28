import {
  productsControllerAddV1,
  productsControllerArchiveV1,
  productsControllerGetV1,
  productsControllerListV1,
  productsControllerUpdateV1,
  taxRatesControllerListV1,
} from '@stackpos/api-client';
import {
  catalogErrorCodes,
  productArchiveSchema,
  productCreateSchema,
  productQuerySchema,
  productsResponseSchema,
  productUpdateSchema,
  productViewSchema,
  taxRatesResponseSchema,
  type ProductView,
  type TaxRateView,
} from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { answerOf, doneOf, type ApiAnswer } from '../server/answer';
import { apiForRequest } from '../server/api';
import type { Page } from '../shared/use-paged-list';

/** One page of live products by name, or null when it could not be read. */
export const getProducts = createServerFn({ method: 'GET' })
  .validator(productQuerySchema)
  .handler(async ({ data }): Promise<Page<ProductView> | null> => {
    const { search, cursor } = data;
    const query = { ...(search ? { search } : {}), ...(cursor ? { cursor } : {}) };
    const answer = await productsControllerListV1({ client: apiForRequest(), query, cache: 'no-store' });
    const parsed = productsResponseSchema.safeParse(answer.data);
    return parsed.success ? { items: parsed.data.products, nextCursor: parsed.data.nextCursor } : null;
  });

/** The live tax rates, or null when they could not be read. */
export const getTaxRates = createServerFn({ method: 'GET' }).handler(
  async (): Promise<readonly TaxRateView[] | null> => {
    const answer = await taxRatesControllerListV1({ client: apiForRequest(), cache: 'no-store' });
    const parsed = taxRatesResponseSchema.safeParse(answer.data);
    return parsed.success ? parsed.data.taxRates : null;
  },
);

/** `POST /api/v1/products`. When an earlier try worked but its answer got lost, answers with what was saved. */
export const addProduct = createServerFn({ method: 'POST' })
  .validator(productCreateSchema)
  .handler(async ({ data }): Promise<ApiAnswer<ProductView>> => {
    const client = apiForRequest();
    const added = answerOf(productViewSchema, await productsControllerAddV1({ client, body: data }));
    if (added.ok || added.code !== catalogErrorCodes.alreadyAdded) return added;
    return answerOf(productViewSchema, await productsControllerGetV1({ client, path: { id: data.id } }));
  });

/** A save that came too late carries the product as it is now (spec 0009, AC-12). */
export type ProductSave = ApiAnswer<ProductView> & { readonly current?: ProductView };

const conflictSchema = z.object({ error: z.object({ details: z.object({ product: productViewSchema }) }) });

/** `PUT /api/v1/products/:id`. */
export const updateProduct = createServerFn({ method: 'POST' })
  .validator(productUpdateSchema.extend({ id: z.string() }))
  .handler(async ({ data: { id, ...body } }): Promise<ProductSave> => {
    const answer = await productsControllerUpdateV1({ client: apiForRequest(), path: { id }, body });
    const conflict = conflictSchema.safeParse(answer.error);
    return {
      ...answerOf(productViewSchema, answer),
      ...(conflict.success ? { current: conflict.data.error.details.product } : {}),
    };
  });

/** `POST /api/v1/products/:id/archive`. */
export const archiveProduct = createServerFn({ method: 'POST' })
  .validator(productArchiveSchema.extend({ id: z.string() }))
  .handler(async ({ data: { id, version } }): Promise<ApiAnswer<null>> =>
    doneOf(await productsControllerArchiveV1({ client: apiForRequest(), path: { id }, body: { version } })),
  );
