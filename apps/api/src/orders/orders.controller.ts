import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  corePermissions,
  orderDetailSchema,
  ordersResponseSchema,
  type OrderDetail,
  type OrdersResponse,
} from '@stackpos/core';
import { z } from 'zod';
import { RequirePermission } from '../auth/access.js';
import { openApi } from '../http/openapi.js';
import { OrderReader } from './order-reader.service.js';

const querySchema = z.object({ cursor: z.string().max(1000).optional() });

/** The dashboard's order pages (spec 0009). They never change an order. */
@ApiTags('orders')
@Controller('orders')
@RequirePermission(corePermissions.ordersView)
export class OrdersController {
  constructor(private readonly orders: OrderReader) {}

  @Get()
  @ApiQuery({ name: 'cursor', required: false })
  @ApiOkResponse({ description: 'Orders, newest first, 50 a page.', schema: openApi(ordersResponseSchema) })
  list(@Query({ schema: querySchema }) query: z.infer<typeof querySchema>): Promise<OrdersResponse> {
    return this.orders.list(query.cursor);
  }

  @Get(':id')
  @ApiOkResponse({ description: 'The whole order.', schema: openApi(orderDetailSchema) })
  get(@Param('id') id: string): Promise<OrderDetail> {
    return this.orders.get(id);
  }
}
