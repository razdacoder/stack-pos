import { defineModule } from '@stackpos/core';
import { z } from 'zod';

/**
 * The restaurant module's manifest, run by the till and the server. Feature 8 adds its workflow and
 * feature 7 its pricing strategies. Key and vocabulary match package.json `stackpos` (tested).
 */
export const restaurantModule = defineModule({
  key: 'restaurant',
  name: 'Restaurant',
  vocabulary: ['kitchen', 'diner', 'covers', 'waiter'],
  settings: z.object({}),
  permissions: [],
  guards: [],
});
