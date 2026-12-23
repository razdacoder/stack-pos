import {
  applyDecorators,
  HttpStatus,
  Injectable,
  SetMetadata,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { branchIdSchema, moduleErrorCodes } from '@stackpos/core';
import { ApiError } from '../errors/api-error.js';
import { ModuleStateService } from './module-state.service.js';

/** Route metadata key for `@ModuleRoute`. */
export const MODULE_ROUTE_METADATA = 'stackpos:module-route';

/** Where a module route reads the branch it acts for. No default: every controller states it. */
export interface ModuleRouteOptions {
  branch: 'param' | 'query' | 'none';
}

/** What `@ModuleRoute` stores. */
export interface ModuleRouteMetadata extends ModuleRouteOptions {
  key: string;
}

interface BranchRequest {
  branchId?: unknown;
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
}

/**
 * Refuses a module route for a branch the module is off for (spec 0004, branch check). Reads the
 * live state, so a branch switch applies with no restart. Prefers `request.branchId` once the auth
 * layer sets it.
 */
@Injectable()
export class ModuleBranchGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly state: ModuleStateService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const meta = this.reflector.getAllAndOverride<ModuleRouteMetadata | undefined>(MODULE_ROUTE_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!meta || meta.branch === 'none') return true;
    const request = context.switchToHttp().getRequest<BranchRequest>();
    const raw = request.branchId ?? (meta.branch === 'param' ? request.params : request.query)?.['branchId'];
    const branch = branchIdSchema.safeParse(raw);
    if (!branch.success) {
      throw new ApiError(HttpStatus.BAD_REQUEST, moduleErrorCodes.branchRequired, 'A valid branchId is required');
    }
    if (!this.state.current().isEnabledFor(meta.key, branch.data)) {
      throw new ApiError(
        HttpStatus.FORBIDDEN,
        moduleErrorCodes.moduleDisabledForBranch,
        `Module ${meta.key} is off for this branch`,
      );
    }
    return true;
  }
}

/** Marks a module controller (or route) and checks the branch on every request. */
export function ModuleRoute(key: string, options: ModuleRouteOptions) {
  return applyDecorators(
    SetMetadata(MODULE_ROUTE_METADATA, { key, ...options } satisfies ModuleRouteMetadata),
    UseGuards(ModuleBranchGuard),
  );
}
