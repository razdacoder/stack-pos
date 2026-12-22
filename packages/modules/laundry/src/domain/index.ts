import { defineModule } from '@stackpos/core';
import { z } from 'zod';

/**
 * The laundry module's manifest, run by the till and the server. Feature 8 adds its workflow and
 * feature 7 its pricing strategies. Key and vocabulary match package.json `stackpos` (tested).
 */
export const laundryModule = defineModule({
  key: 'laundry',
  name: 'Laundry',
  vocabulary: ['garment', 'washing', 'ironing'],
  settings: z.object({}),
  permissions: [],
  guards: [],
});
