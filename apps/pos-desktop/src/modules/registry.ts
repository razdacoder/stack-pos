import { retailModule } from '@stackpos/module-retail/domain';
import type { TillModuleEntry } from '../module-host/module-host.js';

/** Every module this till build knows. The only file that lists them all (spec 0004). */
export const tillModules: Readonly<Record<string, TillModuleEntry>> = {
  retail: {
    definition: retailModule,
    screens: () => import('@stackpos/module-retail/till').then((m) => ({ default: m.RetailTillHome })),
  },
};
