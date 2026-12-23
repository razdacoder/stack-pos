import { Module, type DynamicModule } from '@nestjs/common';
import type { AppRole } from '../../config/env.js';
import { LaundryController } from './laundry.controller.js';

/** The laundry feature module. Controllers only on the api role. */
@Module({})
export class LaundryModule {
  static forRole(role: AppRole): DynamicModule {
    return { module: LaundryModule, controllers: role === 'api' ? [LaundryController] : [] };
  }
}
