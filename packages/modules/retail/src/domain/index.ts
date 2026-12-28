import { defineModule } from '@stackpos/core';
import { z } from 'zod';
import { retailOrderFlow } from './order-flow.js';

export { retailOrderFlow } from './order-flow.js';

/**
 * The retail module's manifest, run by the till and the server. Key and vocabulary match package.json `stackpos` (tested).
 */
export const retailModule = defineModule({
  key: 'retail',
  name: 'Retail',
  availableForSetup: true,
  vocabulary: [],
  settings: z.object({}),
  permissions: [],
  guards: [],
  workflows: { order: retailOrderFlow },
});
