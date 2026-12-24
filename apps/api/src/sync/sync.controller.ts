import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import {
  orderSyncStateSchema,
  syncPullLineSchema,
  syncPullRequestSchema,
  syncPushRequestSchema,
  syncPushResponseSchema,
  takeOverRequestSchema,
  tillErrorCodes,
  type OrderSyncState,
  type SyncPullRequest,
  type SyncPushRequest,
  type SyncPushResponse,
  type TakeOverRequest,
} from '@stackpos/core';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiError } from '../errors/api-error.js';
import { openApi } from '../http/openapi.js';
import { changeContext } from '../module-system/modules.controller.js';
import { AllowRecovery, CurrentTill, TillGuard, type TillRow } from '../tills/till-guard.js';
import { PULL_RETRY_SECONDS, PullService } from './pull.service.js';
import { PushService } from './push.service.js';
import { TakeOverService } from './take-over.service.js';

/** The routes a paired till uses (spec 0008). */
@ApiTags('till')
@ApiBearerAuth()
@Controller('till')
@UseGuards(TillGuard)
export class SyncController {
  constructor(
    private readonly pushes: PushService,
    private readonly pulls: PullService,
    private readonly takeOvers: TakeOverService,
  ) {}

  @Post('sync/push')
  @HttpCode(HttpStatus.OK)
  @AllowRecovery()
  @ApiOkResponse({ description: 'What became of each event.', schema: openApi(syncPushResponseSchema) })
  push(
    @CurrentTill() till: TillRow,
    @Body({ schema: syncPushRequestSchema }) body: SyncPushRequest,
  ): Promise<SyncPushResponse> {
    return this.pushes.push(till, body);
  }

  @Post('sync/pull')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({
    description: 'One JSON object per line. Complete only when the last line is `end`.',
    content: { 'application/x-ndjson': { schema: openApi(syncPullLineSchema) } },
  })
  async pull(
    @CurrentTill() till: TillRow,
    @Body({ schema: syncPullRequestSchema }) body: SyncPullRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<StreamableFile> {
    try {
      const stream = await this.pulls.pull(till, body);
      return new StreamableFile(stream, { type: 'application/x-ndjson' });
    } catch (error) {
      if (error instanceof ApiError && error.code === tillErrorCodes.pullBusy) {
        reply.header('Retry-After', String(PULL_RETRY_SECONDS));
      }
      throw error;
    }
  }

  @Post('orders/:orderId/take-over')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: 'The order, now held by this till.', schema: openApi(orderSyncStateSchema) })
  takeOver(
    @CurrentTill() till: TillRow,
    @Param('orderId') orderId: string,
    @Body({ schema: takeOverRequestSchema }) body: TakeOverRequest,
    @Req() request: FastifyRequest,
  ): Promise<OrderSyncState> {
    return this.takeOvers.takeOver(till, orderId, body, changeContext(request));
  }
}
