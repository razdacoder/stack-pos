import { Body, Controller, Get, Param, Put, Req } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  corePermissions,
  moduleUpdateResponseSchema,
  moduleUpdateSchema,
  modulesResponseSchema,
  type ModulesResponse,
  type ModuleUpdate,
  type ModuleUpdateResponse,
} from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ModuleSettingsService, type ChangeContext } from './module-settings.service.js';
import { RequirePermission, SignedIn } from '../auth/access.js';

const openApi = (s: z.ZodType) => z.toJSONSchema(s, { target: 'openapi-3.0' }) as object;

/** The request facts the audit row records. */
export function changeContext(request: FastifyRequest): ChangeContext {
  return { actorUserId: request.actor?.userId ?? null, ip: request.ip || null, requestId: request.id };
}

/** Module management (spec 0004, API surface). */
@ApiTags('modules')
@Controller('modules')
export class ModulesController {
  constructor(private readonly modules: ModuleSettingsService) {}

  @Get()
  @SignedIn()
  @ApiOkResponse({
    description: 'Every module this build knows, its switches and settings.',
    schema: openApi(modulesResponseSchema),
  })
  list(): Promise<ModulesResponse> {
    return this.modules.list();
  }

  @Put(':key')
  @RequirePermission(corePermissions.modulesManage)
  @ApiOkResponse({ description: 'The module after the change.', schema: openApi(moduleUpdateResponseSchema) })
  updateBusiness(
    @Param('key') key: string,
    @Body({ schema: moduleUpdateSchema }) body: ModuleUpdate,
    @Req() request: FastifyRequest,
  ): Promise<ModuleUpdateResponse> {
    return this.modules.updateBusiness(key, body, changeContext(request));
  }

  @Put(':key/branches/:branchId')
  @RequirePermission(corePermissions.modulesManage)
  @ApiOkResponse({ description: 'The module after the change.', schema: openApi(moduleUpdateResponseSchema) })
  updateBranch(
    @Param('key') key: string,
    @Param('branchId') branchId: string,
    @Body({ schema: moduleUpdateSchema }) body: ModuleUpdate,
    @Req() request: FastifyRequest,
  ): Promise<ModuleUpdateResponse> {
    return this.modules.updateBranch(key, branchId, body, changeContext(request));
  }
}
