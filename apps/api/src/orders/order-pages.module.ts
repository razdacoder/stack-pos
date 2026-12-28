import { Module } from '@nestjs/common';
import { OrderReader } from './order-reader.service.js';
import { OrdersController } from './orders.controller.js';

/** The dashboard's read only order routes. Api role only, unlike `OrdersModule`. */
@Module({ controllers: [OrdersController], providers: [OrderReader] })
export class OrderPagesModule {}
