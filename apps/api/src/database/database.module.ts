import { Module, type DynamicModule } from '@nestjs/common';
import { DrizzleModule } from '@nestjs/drizzle';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';
import { MigrationStatus } from './migration-status.service.js';

/**
 * The only Postgres access in Stackpos (spec 0001 rule 1). Global: every module can inject the db.
 * Migrations run before Nest starts, in the boot step (spec 0004), never here.
 */
@Module({})
export class DatabaseModule {
  static forRoot(): DynamicModule {
    return {
      module: DatabaseModule,
      global: true,
      imports: [
        DrizzleModule.forRootAsync({
          inject: [ENV],
          useFactory: (env: Env) => {
            const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });
            return { db: drizzle({ client: pool }) };
          },
        }),
      ],
      providers: [MigrationStatus],
      exports: [DrizzleModule, MigrationStatus],
    };
  }
}
