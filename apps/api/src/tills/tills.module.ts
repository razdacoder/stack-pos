import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { PairingController } from './pairing.controller.js';
import { PairingService } from './pairing.service.js';
import { TillGuard } from './till-guard.js';
import { TillsController } from './tills.controller.js';
import { TillsService } from './tills.service.js';

/** Tills: the dashboard routes, pairing, and the guard every other till route uses. Api role only. */
@Module({
  imports: [ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 10 }] })],
  controllers: [TillsController, PairingController],
  providers: [TillsService, PairingService, TillGuard],
  exports: [TillsService, TillGuard],
})
export class TillsModule {}
