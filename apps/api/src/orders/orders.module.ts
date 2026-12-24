import { Module } from '@nestjs/common';
import { OrderWorkflow } from './order-workflow.service.js';
import { StaffPermissions } from './staff-permissions.js';

/** Orders on the server. Sync calls `OrderWorkflow`; the routes come with feature 10. */
@Module({ providers: [OrderWorkflow, StaffPermissions], exports: [OrderWorkflow, StaffPermissions] })
export class OrdersModule {}
