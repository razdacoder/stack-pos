import { AuthenticationModule } from '@nestjs/authentication';
import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Env } from '../config/env.js';
import { OrdersModule } from '../orders/orders.module.js';
import { AuthController } from './auth.controller.js';
import { PermissionGuard } from './permission-guard.js';
import { SessionGuard } from './session-guard.js';
import { PostgresSessionStore, SessionCookie } from './session-store.js';

/** Dashboard sessions and the two guards every route passes, in this order (spec 0009). Api role only. */
@Module({})
export class AuthModule {
  static forRoot(env: Env): DynamicModule {
    const publicUrl = new URL(env.PUBLIC_URL);
    return {
      module: AuthModule,
      imports: [
        AuthenticationModule.forRoot({
          globalGuard: false,
          session: {
            idleTtl: '12h',
            absoluteTtl: '7d',
            touchInterval: '1m',
            // The package names the cookie `__Host-sid` when it is secure and `sid` when it is not.
            cookie: { secure: publicUrl.protocol === 'https:' },
            trustedOrigins: [publicUrl.origin],
          },
        }),
        OrdersModule,
      ],
      controllers: [AuthController],
      providers: [
        PostgresSessionStore,
        SessionCookie,
        { provide: APP_GUARD, useClass: SessionGuard },
        { provide: APP_GUARD, useClass: PermissionGuard },
      ],
    };
  }
}
