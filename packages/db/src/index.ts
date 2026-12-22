import { fileURLToPath } from 'node:url';

export * as schema from './schema/index.js';
export { pullColumns, type PullableTable } from './pull.js';
export { personalDataColumns, type PersonalDataColumn } from './personal-data.js';

/** Absolute path of the generated migrations folder, for `migrate()` at API boot. */
export const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));
