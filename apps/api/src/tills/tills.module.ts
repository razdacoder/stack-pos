import { Module } from '@nestjs/common';
import { PairingController } from './pairing.controller.js';
import { PairingService } from './pairing.service.js';
import { TillGuard } from './till-guard.js';
import { TillsController } from './tills.controller.js';
import { TillsService } from './tills.service.js';

/** Tills: the dashboard routes, pairing, and the guard every other till route uses. Api role only. */
@Module({
  controllers: [TillsController, PairingController],
  providers: [TillsService, PairingService, TillGuard],
  exports: [TillsService, TillGuard],
})
export class TillsModule {}
