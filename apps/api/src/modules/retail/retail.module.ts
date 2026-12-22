import { Module, type DynamicModule } from '@nestjs/common';
import type { AppRole } from '../../config/env.js';
import { RetailController } from './retail.controller.js';

/** The retail feature module. Controllers only on the api role. */
@Module({})
export class RetailModule {
  static forRole(role: AppRole): DynamicModule {
    return { module: RetailModule, controllers: role === 'api' ? [RetailController] : [] };
  }
}
