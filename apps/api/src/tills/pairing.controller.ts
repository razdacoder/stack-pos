import { Body, Controller, HttpCode, HttpStatus, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  pairTillRequestSchema,
  pairTillResponseSchema,
  type PairTillRequest,
  type PairTillResponse,
} from '@stackpos/core';
import type { FastifyRequest } from 'fastify';
import { openApi } from '../http/openapi.js';
import { changeContext } from '../module-system/modules.controller.js';
import { PairingService } from './pairing.service.js';

/** The only till route without a device token. At most 10 tries a minute from one address. */
@ApiTags('till')
@Controller('till/pair')
@UseGuards(ThrottlerGuard)
export class PairingController {
  constructor(private readonly pairing: PairingService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'The till this machine now is.', schema: openApi(pairTillResponseSchema) })
  pair(
    @Body({ schema: pairTillRequestSchema }) body: PairTillRequest,
    @Req() request: FastifyRequest,
  ): Promise<PairTillResponse> {
    return this.pairing.pair(body, changeContext(request));
  }
}
