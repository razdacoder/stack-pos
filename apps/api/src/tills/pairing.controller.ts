import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  pairTillRequestSchema,
  pairTillResponseSchema,
  type PairTillRequest,
  type PairTillResponse,
} from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { Public } from '../auth/access.js';
import { RateLimited } from '../auth/rate-limit.js';
import { openApi } from '../http/openapi.js';
import { changeContext } from '../module-system/modules.controller.js';
import { PairingService } from './pairing.service.js';

/** The only till route without a device token. At most 10 tries a minute from one address. */
@ApiTags('till')
@Controller('till/pair')
@Public()
export class PairingController {
  constructor(private readonly pairing: PairingService) {}

  @Post()
  @RateLimited('address')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'The till this machine now is.', schema: openApi(pairTillResponseSchema) })
  pair(
    @Body({ schema: pairTillRequestSchema }) body: PairTillRequest,
    @Req() request: FastifyRequest,
  ): Promise<PairTillResponse> {
    return this.pairing.pair(body, changeContext(request));
  }
}
