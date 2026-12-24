import { defineModule } from '@stackpos/core';
import { z } from 'zod';
import { restaurantOrderFlow, restaurantPermissions } from './order-flow.js';

export { restaurantOrderFlow, restaurantPermissions } from './order-flow.js';

/**
 * The restaurant module's manifest, run by the till and the server. Key and vocabulary match package.json `stackpos` (tested).
 */
export const restaurantModule = defineModule({
  key: 'restaurant',
  name: 'Restaurant',
  vocabulary: ['kitchen', 'diner', 'covers', 'waiter'],
  settings: z.object({}),
  permissions: [
    {
      key: restaurantPermissions.voidSent,
      description: 'Void an order that was already sent to the kitchen',
      defaultRoles: ['owner', 'manager'],
    },
  ],
  guards: [],
  workflows: { order: restaurantOrderFlow },
});
