import { Module } from '@nestjs/common';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';
import { BrandingController } from './branding.controller.js';
import { BrandingService } from './branding.service.js';
import { LOGO_STORE, logoStoreFor } from './logo-store.js';

@Module({
  controllers: [BrandingController],
  providers: [BrandingService, { provide: LOGO_STORE, useFactory: (env: Env) => logoStoreFor(env), inject: [ENV] }],
})
export class BrandingModule {}
