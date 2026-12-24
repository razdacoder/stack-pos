import { defineModule } from '@stackpos/core';
import { z } from 'zod';
import { laundryOrderFlow, laundryPermissions } from './order-flow.js';

export { laundryOrderFlow, laundryPermissions } from './order-flow.js';

/** The laundry module's settings. */
export const laundrySettingsSchema = z.object({
  /** May staff mark an order ready without the processing step? */
  allowSkipProcessing: z.boolean().default(false),
});

/**
 * The laundry module's manifest, run by the till and the server. Key and vocabulary match package.json `stackpos` (tested).
 */
export const laundryModule = defineModule({
  key: 'laundry',
  name: 'Laundry',
  vocabulary: ['garment', 'washing', 'ironing'],
  settings: laundrySettingsSchema,
  permissions: [
    {
      key: laundryPermissions.releaseUnpaid,
      description: 'Hand over an order before it is fully paid',
      defaultRoles: ['owner', 'manager'],
    },
  ],
  guards: [],
  workflows: { order: laundryOrderFlow },
});
