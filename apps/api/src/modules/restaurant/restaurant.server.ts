import { restaurantModule } from '@stackpos/module-restaurant/domain';
import { defineServerModule } from '../../module-system/server-module.js';
import { RestaurantModule } from './restaurant.module.js';

/** The restaurant module's server half. */
export const restaurantServer = defineServerModule({
  definition: restaurantModule,
  feature: ({ role }) => RestaurantModule.forRole(role),
  events: [],
});
