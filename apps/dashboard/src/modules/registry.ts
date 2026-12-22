import { retailNav } from '@stackpos/module-retail/dashboard';
import type { DashboardModuleEntry } from '../module-host/modules';

/** Every module this dashboard build knows. The only file that lists them all (spec 0004). */
export const dashboardModules: Readonly<Record<string, DashboardModuleEntry>> = {
  retail: { name: 'Retail', nav: retailNav },
};
