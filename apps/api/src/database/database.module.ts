import { Logger, Module, type DynamicModule } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';
import { runMigrations } from './migrate.js';
import { MigrationStatus } from './migration-status.service.js';

export interface DatabaseOptions {
  /** Run forward migrations on boot under the advisory lock. Only the `api` role does this. */
  migrate: boolean;
}

/** The only Postgres access in Stackpos (spec 0001 rule 1). Global: every module can inject the db. */
@Module({})
export class DatabaseModule {
  static forRoot(options: DatabaseOptions): DynamicModule {
    return {
      module: DatabaseModule,
      global: true,
      imports: [
        DrizzleModule.forRootAsync({
          inject: [ENV],
          useFactory: async (env: Env) => {
            const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });
            const db = drizzle({ client: pool });
            if (options.migrate) {
              await runMigrations(pool, db, new Logger('Migrations'));
            }
            return { db };
          },
        }),
      ],
      providers: [MigrationStatus],
      exports: [DrizzleModule, MigrationStatus],
    };
  }
}
