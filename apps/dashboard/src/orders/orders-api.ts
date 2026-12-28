import { ordersControllerGetV1, ordersControllerListV1 } from '@stackpos/api-client';
import { orderDetailSchema, ordersResponseSchema, type OrderDetail, type OrderListItem } from '@stackpos/core';
import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { answerOf, type ApiAnswer } from '../server/answer';
import { apiForRequest } from '../server/api';
import type { Page } from '../shared/use-paged-list';

/** One page of orders, newest first, or null when it could not be read. */
export const getOrders = createServerFn({ method: 'GET' })
  .validator(z.object({ cursor: z.string().optional() }))
  .handler(async ({ data: { cursor } }): Promise<Page<OrderListItem> | null> => {
    const query = cursor ? { cursor } : {};
    const answer = await ordersControllerListV1({ client: apiForRequest(), query, cache: 'no-store' });
    const parsed = ordersResponseSchema.safeParse(answer.data);
    return parsed.success ? { items: parsed.data.orders, nextCursor: parsed.data.nextCursor } : null;
  });

/** `GET /api/v1/orders/:id`. */
export const getOrder = createServerFn({ method: 'GET' })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }): Promise<ApiAnswer<OrderDetail>> =>
    answerOf(
      orderDetailSchema,
      await ordersControllerGetV1({ client: apiForRequest(), path: data, cache: 'no-store' }),
    ),
  );
