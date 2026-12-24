import type pg from 'pg';
import type { Database } from '../database/database.js';

/** The pool under the injected Drizzle client, for work that needs one connection to itself. */
export function poolOf(db: Database): pg.Pool {
  return (db as Database & { $client: pg.Pool }).$client;
}
