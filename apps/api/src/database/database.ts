import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/** The injected Drizzle client type (`@InjectDrizzle() db: Database`). */
export type Database = NodePgDatabase;
