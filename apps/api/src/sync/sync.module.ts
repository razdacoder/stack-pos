import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { TillsModule } from '../tills/tills.module.js';
import { DrawerApplier } from './drawer-applier.js';
import { EventSettler } from './event-settler.js';
import { SyncMaintenance } from './maintenance.service.js';
import { OrderAppliers } from './order-appliers.js';
import { ParkedController } from './parked.controller.js';
import { ParkedEvents } from './parked.service.js';
import { PriceRecheck } from './price-recheck.service.js';
import { PullService } from './pull.service.js';
import { PushService } from './push.service.js';
import { SyncController } from './sync.controller.js';
import { TakeOverService } from './take-over.service.js';

/** Till sync (spec 0008): push, pull, parked events and takeover. Api role only. */
@Module({
  imports: [OrdersModule, TillsModule],
  controllers: [SyncController, ParkedController],
  providers: [
    DrawerApplier,
    EventSettler,
    OrderAppliers,
    ParkedEvents,
    PriceRecheck,
    PullService,
    PushService,
    SyncMaintenance,
    TakeOverService,
  ],
})
export class SyncModule {}
