import { Controller, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { corePermissions, parkedRetryResponseSchema, type ParkedRetryResponse } from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { openApi } from '../http/openapi.js';
import { changeContext } from '../module-system/modules.controller.js';
import { RequirePermission } from '../module-system/require-permission.js';
import { TillsService } from '../tills/tills.service.js';
import { ParkedEvents } from './parked.service.js';

/** The dashboard's way to try a till's parked events again (spec 0008, AC-12). */
@ApiTags('tills')
@Controller('tills')
@RequirePermission(corePermissions.tillsManage)
export class ParkedController {
  constructor(
    private readonly tills: TillsService,
    private readonly parked: ParkedEvents,
  ) {}

  @Post(':id/parked/retry')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'How many were applied.', schema: openApi(parkedRetryResponseSchema) })
  async retry(@Param('id') id: string, @Req() request: FastifyRequest): Promise<ParkedRetryResponse> {
    return this.parked.retryTill(await this.tills.require(id), changeContext(request));
  }
}
