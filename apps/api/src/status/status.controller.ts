import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { nowTimestamp, systemStatusSchema, type ModuleStatus, type SystemStatus } from '@stackpos/core';
import { z } from 'zod';
import { SignedIn } from '../auth/access.js';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';
import { MigrationStatus } from '../database/migration-status.service.js';
import type { BootModules } from '../module-system/boot.js';
import { ModuleStateService } from '../module-system/module-state.service.js';
import { BOOT_MODULES } from '../module-system/tokens.js';
import { WorkerClient } from '../worker/worker-client.service.js';

/** `GET /api/v1/status`: the API's view of the deployment, shown on the dashboard status page. */
@ApiTags('status')
@SignedIn()
@Controller('status')
export class StatusController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(BOOT_MODULES) private readonly boot: BootModules,
    private readonly moduleState: ModuleStateService,
    private readonly migrations: MigrationStatus,
    private readonly worker: WorkerClient,
  ) {}

  @Get()
  @ApiOkResponse({
    description: 'Health of the API, the database and the worker, and the modules this process loaded.',
    schema: z.toJSONSchema(systemStatusSchema, { target: 'openapi-3.0' }) as object,
  })
  async status(): Promise<SystemStatus> {
    const [database, worker] = await Promise.all([this.migrations.check(), this.worker.health()]);
    return {
      api: { status: 'up', version: this.env.APP_VERSION },
      database: database.ok ? { status: 'up' } : { status: 'down', detail: database.detail },
      worker,
      modules: await this.moduleStatus(database.ok),
      checkedAt: nowTimestamp(),
    };
  }

  private async moduleStatus(databaseUp: boolean): Promise<ModuleStatus> {
    const { state, loadFailed } = this.boot;
    const restartRequired = databaseUp && this.moduleState.restartRequired((await this.moduleState.reload()).state);
    return {
      loaded: this.moduleState.bootLoaded(),
      skippedUnknown: [...state.skippedUnknown],
      gateDenied: [...state.gateDenied],
      loadFailed: loadFailed.map((f) => f.key),
      restartRequired,
      ...(state.primaryUnknown === null ? {} : { primaryUnknown: state.primaryUnknown }),
    };
  }
}
