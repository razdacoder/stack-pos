import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { GettingStartedController } from './getting-started.controller.js';
import { SetupController } from './setup.controller.js';
import { SetupService } from './setup.service.js';

/** First run setup and the steps after it. Api role only. */
@Module({
  imports: [OrdersModule],
  controllers: [SetupController, GettingStartedController],
  providers: [SetupService],
  exports: [SetupService],
})
export class SetupModule {}
