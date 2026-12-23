import { Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiAcceptedResponse, ApiTags } from '@nestjs/swagger';
import { corePermissions, restartResponseSchema, type RestartResponse } from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { changeContext } from './modules.controller.js';
import { RequirePermission } from './require-permission.js';
import { RestartService } from './restart.service.js';

/** `POST /api/v1/system/restart` (spec 0004, AC-10). */
@ApiTags('system')
@Controller('system')
export class SystemController {
  constructor(private readonly restart: RestartService) {}

  @Post('restart')
  @HttpCode(HttpStatus.ACCEPTED)
  @RequirePermission(corePermissions.systemRestart)
  @ApiAcceptedResponse({
    description: 'Both processes finish in flight work, exit and come back with the new loaded set.',
    schema: z.toJSONSchema(restartResponseSchema, { target: 'openapi-3.0' }) as object,
  })
  async request(@Req() request: FastifyRequest): Promise<RestartResponse> {
    await this.restart.request(changeContext(request));
    return { restarting: true };
  }
}
