import { retailModule } from '@stackpos/module-retail/domain';
import { defineServerModule } from '../../module-system/server-module.js';
import { RetailModule } from './retail.module.js';

/** The retail module's server half. */
export const retailServer = defineServerModule({
  definition: retailModule,
  feature: ({ role }) => RetailModule.forRole(role),
  events: [],
});
