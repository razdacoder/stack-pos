import { Controller, Get, Inject, ServiceUnavailableException, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';
import { MigrationStatus } from '../database/migration-status.service.js';

/** `/api/healthz` (process up, never touches the DB) and `/api/readyz` (DB reachable, migrations applied). */
@ApiTags('health')
@Controller({ version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly migrations: MigrationStatus,
  ) {}

  @Get('healthz')
  @ApiOkResponse({ description: 'The process is up.' })
  healthz() {
    return { status: 'ok', role: this.env.APP_ROLE, version: this.env.APP_VERSION };
  }

  @Get('readyz')
  @ApiOkResponse({ description: 'The database is reachable and every migration is applied.' })
  @ApiServiceUnavailableResponse({ description: 'Not ready yet.' })
  async readyz() {
    const check = await this.migrations.check();
    if (!check.ok) {
      throw new ServiceUnavailableException({ status: 'not_ready', detail: check.detail });
    }
    return { status: 'ready', role: this.env.APP_ROLE };
  }
}
