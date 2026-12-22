import { Module, type DynamicModule } from '@nestjs/common';
import type { AppRole } from '../../config/env.js';
import { RestaurantController } from './restaurant.controller.js';

/** The restaurant feature module. Controllers only on the api role. */
@Module({})
export class RestaurantModule {
  static forRole(role: AppRole): DynamicModule {
    return { module: RestaurantModule, controllers: role === 'api' ? [RestaurantController] : [] };
  }
}
