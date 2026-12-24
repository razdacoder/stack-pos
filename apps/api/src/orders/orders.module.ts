import { Module } from '@nestjs/common';
import { OrderWorkflow } from './order-workflow.service.js';
import { StaffPermissions } from './staff-permissions.js';

/** Orders on the server. No routes yet: features 9 (sync) and 10 (first sale) call `OrderWorkflow`. */
@Module({ providers: [OrderWorkflow, StaffPermissions], exports: [OrderWorkflow] })
export class OrdersModule {}
