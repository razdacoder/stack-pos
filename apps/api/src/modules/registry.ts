import type { ServerModule } from '../module-system/server-module.js';
import { laundryServer } from './laundry/laundry.server.js';
import { restaurantServer } from './restaurant/restaurant.server.js';
import { retailServer } from './retail/retail.server.js';

/** Every module this build knows, server side. The only file that lists them all (spec 0004). */
export const serverModules: readonly ServerModule[] = [retailServer, laundryServer, restaurantServer];
