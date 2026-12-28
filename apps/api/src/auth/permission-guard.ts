import { HttpStatus, Injectable, Logger, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDrizzle } from '@nestjs/drizzle';
import { authErrorCodes } from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import { StaffPermissions } from '../orders/staff-permissions.js';
import { ACCESS_METADATA, type Access } from './access.js';
import type { SessionUser } from './session-user.js';
import { notSignedIn } from './session-guard.js';

/**
 * Checks what a route asks for (spec 0009, AC-8). Runs after `SessionGuard`. It reads the person's role on every
 * request, so a changed role counts at once, and refuses a route that names no access.
 */
@Injectable()
export class PermissionGuard implements CanActivate {
  private readonly logger = new Logger('Access');

  constructor(
    private readonly reflector: Reflector,
    @InjectDrizzle() private readonly db: Database,
    private readonly permissions: StaffPermissions,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = this.reflector.getAllAndOverride<Access | undefined>(ACCESS_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!access) {
      const route = `${context.getClass().name}.${context.getHandler().name}`;
      this.logger.error({ event: 'access.undeclared', route }, `${route} names no access, so nobody can use it`);
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        authErrorCodes.permissionUndeclared,
        'This route is closed: it does not say who may use it',
      );
    }
    if (access.kind === 'public' || access.kind === 'till') return true;

    const request = context.switchToHttp().getRequest<FastifyRequest & { user?: SessionUser | null }>();
    const actor = request.user ? await this.permissions.actor(this.db, request.user.id) : undefined;
    if (!actor) throw notSignedIn();
    if (access.kind === 'permission' && !actor.permissions.has(access.key)) {
      throw new ApiError(HttpStatus.FORBIDDEN, authErrorCodes.permissionDenied, 'You may not do this');
    }
    request.actor = actor;
    return true;
  }
}
