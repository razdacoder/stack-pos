import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  corePermissions,
  pairingCodeResponseSchema,
  tillCreatedSchema,
  tillCreateSchema,
  tillRecoveryResponseSchema,
  tillsResponseSchema,
  tillViewSchema,
  type PairingCodeResponse,
  type TillCreate,
  type TillCreated,
  type TillRecoveryResponse,
  type TillsResponse,
  type TillView,
} from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { openApi } from '../http/openapi.js';
import { changeContext } from '../module-system/modules.controller.js';
import { RequirePermission } from '../module-system/require-permission.js';
import { TillsService } from './tills.service.js';

/** The dashboard's till routes (spec 0008). Open until feature 14 enforces the permissions. */
@ApiTags('tills')
@Controller('tills')
@RequirePermission(corePermissions.tillsManage)
export class TillsController {
  constructor(private readonly tills: TillsService) {}

  @Get()
  @ApiOkResponse({ description: 'Every till and how it is doing.', schema: openApi(tillsResponseSchema) })
  list(): Promise<TillsResponse> {
    return this.tills.list();
  }

  @Post()
  @ApiCreatedResponse({ description: 'The new till and its pairing code.', schema: openApi(tillCreatedSchema) })
  add(@Body({ schema: tillCreateSchema }) body: TillCreate, @Req() request: FastifyRequest): Promise<TillCreated> {
    return this.tills.add(body, changeContext(request));
  }

  @Post(':id/pairing-code')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'A new code; the old one stops working.', schema: openApi(pairingCodeResponseSchema) })
  newCode(@Param('id') id: string, @Req() request: FastifyRequest): Promise<PairingCodeResponse> {
    return this.tills.newCode(id, changeContext(request));
  }

  @Post(':id/revoke')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'The till after switching it off.', schema: openApi(tillViewSchema) })
  revoke(@Param('id') id: string, @Req() request: FastifyRequest): Promise<TillView> {
    return this.tills.revoke(id, changeContext(request));
  }

  @Post(':id/recovery')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(corePermissions.tillsRecover)
  @ApiOkResponse({ description: 'Until when the till may send.', schema: openApi(tillRecoveryResponseSchema) })
  allowRecovery(@Param('id') id: string, @Req() request: FastifyRequest): Promise<TillRecoveryResponse> {
    return this.tills.allowRecovery(id, changeContext(request));
  }
}
