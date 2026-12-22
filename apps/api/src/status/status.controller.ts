import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { nowTimestamp, systemStatusSchema, type SystemStatus } from '@stackpos/core';
import { z } from 'zod';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';
import { MigrationStatus } from '../database/migration-status.service.js';
import { WorkerClient } from '../worker/worker-client.service.js';

/** `GET /api/v1/status`: the API's view of the deployment, shown on the dashboard status page. */
@ApiTags('status')
@Controller('status')
export class StatusController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly migrations: MigrationStatus,
    private readonly worker: WorkerClient,
  ) {}

  @Get()
  @ApiOkResponse({
    description: 'Health of the API, the database and the worker.',
    schema: z.toJSONSchema(systemStatusSchema, { target: 'openapi-3.0' }) as object,
  })
  async status(): Promise<SystemStatus> {
    const [database, worker] = await Promise.all([this.migrations.check(), this.worker.health()]);
    return {
      api: { status: 'up', version: this.env.APP_VERSION },
      database: database.ok ? { status: 'up' } : { status: 'down', detail: database.detail },
      worker,
      checkedAt: nowTimestamp(),
    };
  }
}
