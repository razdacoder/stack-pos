import { Controller, Get, HttpStatus, Inject, Res, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { Public } from '../auth/access.js';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';
import { MigrationStatus } from '../database/migration-status.service.js';

/** `/api/healthz` (process up, never touches the DB) and `/api/readyz` (DB reachable, migrations applied). */
@ApiTags('health')
@Public()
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
  async readyz(@Res({ passthrough: true }) reply: FastifyReply) {
    const check = await this.migrations.check();
    if (!check.ok) {
      // A probe answer, not an error: it keeps its own body rather than the error shape.
      void reply.status(HttpStatus.SERVICE_UNAVAILABLE);
      return { status: 'not_ready', detail: check.detail };
    }
    return { status: 'ready', role: this.env.APP_ROLE };
  }
}
