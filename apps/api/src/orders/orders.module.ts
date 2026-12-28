import { Module } from '@nestjs/common';
import { OrderWorkflow } from './order-workflow.service.js';
import { StaffPermissions } from './staff-permissions.js';

/** Orders on the server. Sync calls `OrderWorkflow`; `OrderPagesModule` holds the dashboard's routes. */
@Module({ providers: [OrderWorkflow, StaffPermissions], exports: [OrderWorkflow, StaffPermissions] })
export class OrdersModule {}
