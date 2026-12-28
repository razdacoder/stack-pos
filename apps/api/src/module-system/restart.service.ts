import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { moduleErrorCodes } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, eq, gt, sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { ChangeContext } from './module-settings.service.js';

/** A second restart within this window is refused. */
export const RESTART_MIN_INTERVAL_S = 30;

const SYSTEM_RESTART = JSON.stringify({ type: 'system.restart' });

/**
 * `POST /api/v1/system/restart` (spec 0004, Restart): one transaction writes the audit row and
 * `NOTIFY app_events '{"type":"system.restart"}'`; every process listening then exits gracefully.
 */
@Injectable()
export class RestartService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  async request(context: ChangeContext): Promise<void> {
    await this.db.transaction(async (tx) => {
      // Serializes concurrent requests, so the 30 s check cannot be raced.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('stackpos.system.restart'))`);
      const a = schema.auditLog;
      const [recent] = await tx
        .select({ id: a.id })
        .from(a)
        .where(
          and(
            eq(a.action, 'system.restart'),
            gt(a.occurredAt, sql`now() - make_interval(secs => ${RESTART_MIN_INTERVAL_S})`),
          ),
        )
        .limit(1);
      if (recent) {
        throw new ApiError(
          HttpStatus.TOO_MANY_REQUESTS,
          moduleErrorCodes.restartTooSoon,
          `A restart was requested less than ${RESTART_MIN_INTERVAL_S} s ago`,
        );
      }
      await tx.insert(a).values({
        action: 'system.restart',
        actorUserId: context.actorUserId,
        entity: 'system',
        entityId: null,
        ip: context.ip,
        requestId: context.requestId,
        occurredAt: sql`now()`,
      });
      await tx.execute(sql`select pg_notify('app_events', ${SYSTEM_RESTART})`);
    });
  }
}
