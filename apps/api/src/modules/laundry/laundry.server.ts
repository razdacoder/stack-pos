import { laundryModule } from '@stackpos/module-laundry/domain';
import { defineServerModule } from '../../module-system/server-module.js';
import { LaundryModule } from './laundry.module.js';

/** The laundry module's server half. */
export const laundryServer = defineServerModule({
  definition: laundryModule,
  feature: ({ role }) => LaundryModule.forRole(role),
  events: [],
});
