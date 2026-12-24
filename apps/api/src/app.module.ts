import { Module, StandardSchemaValidationPipe, type DynamicModule } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { LoggerModule } from 'nestjs-pino';
import { BranchesModule } from './branches/branches.module.js';
import { BrandingModule } from './branding/branding.module.js';
import { EnvModule } from './config/env.module.js';
import type { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { ApiErrorFilter } from './errors/api-error.filter.js';
import { HealthModule } from './health/health.module.js';
import type { BootModules } from './module-system/boot.js';
import { ModuleSystemModule } from './module-system/module-system.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { StatusModule } from './status/status.module.js';
import { SyncModule } from './sync/sync.module.js';
import { TillsModule } from './tills/tills.module.js';

/**
 * One Nest image, two roles (spec 0001, Process roles):
 * - `api`: REST under /api/v1, till sync, status page.
 * - `jobs`: job runner and scheduler (features 21+), health endpoints only.
 * Both wire in core plus the modules the boot step loaded (spec 0004).
 */
@Module({})
export class AppModule {
  static forRole(env: Env, boot: BootModules): DynamicModule {
    const isApi = env.APP_ROLE === 'api';
    return {
      module: AppModule,
      imports: [
        EnvModule.forRoot(env),
        LoggerModule.forRoot({
          pinoHttp: {
            level: env.LOG_LEVEL,
            base: { role: env.APP_ROLE, version: env.APP_VERSION },
            redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
            autoLogging: { ignore: (req) => /\/(healthz|readyz)$/.test(req.url ?? '') },
            transport:
              env.NODE_ENV === 'development' ? { target: 'pino-pretty', options: { singleLine: true } } : undefined,
          },
        }),
        DatabaseModule.forRoot(),
        ModuleSystemModule.forRoot(boot),
        OrdersModule,
        HealthModule,
        ...(isApi ? [StatusModule, BrandingModule, BranchesModule, TillsModule, SyncModule] : []),
      ],
      providers: [
        { provide: APP_FILTER, useClass: ApiErrorFilter },
        { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
      ],
    };
  }
}
