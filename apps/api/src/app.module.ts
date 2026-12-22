import { Module, type DynamicModule } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { EnvModule } from './config/env.module.js';
import type { Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { StatusModule } from './status/status.module.js';

export interface AppModuleOptions {
  /** Override the role default (api migrates, jobs never does). `openapi:emit` turns it off. */
  migrate?: boolean;
}

/**
 * One Nest image, two roles (spec 0001, Process roles):
 * - `api`: REST under /api/v1, migrations on boot, status page.
 * - `jobs`: job runner and scheduler (features 21+), health endpoints only.
 */
@Module({})
export class AppModule {
  static forRole(env: Env, options: AppModuleOptions = {}): DynamicModule {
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
        DatabaseModule.forRoot({ migrate: options.migrate ?? isApi }),
        HealthModule,
        ...(isApi ? [StatusModule] : []),
      ],
    };
  }
}
