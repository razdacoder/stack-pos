import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { ParkedRetryResponse, TillId } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import type { ChangeContext } from '../module-system/module-settings.service.js';
import { audit } from '../tills/audit.js';
import { EventSettler } from './event-settler.js';
import { loadSource } from './source-till.js';

const { syncParkedEvents } = schema;

/** Tries parked events again: at a manager's request, and when the server starts. */
@Injectable()
export class ParkedEvents {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly settler: EventSettler,
  ) {}

  /** A manager asked for one till's. */
  async retryTill(tillId: TillId, context: ChangeContext): Promise<ParkedRetryResponse> {
    const result = await this.retry(tillId);
    await this.db.transaction((tx) =>
      audit(tx, 'sync.parked_retried', { entity: 'till', entityId: tillId, tillId, changes: { ...result } }, context),
    );
    return result;
  }

  /** Every till's, or one till's, one order at a time. */
  async retry(tillId?: TillId): Promise<ParkedRetryResponse> {
    const groups = await this.db
      .selectDistinct({ tillId: syncParkedEvents.tillId, entityId: syncParkedEvents.entityId })
      .from(syncParkedEvents)
      .where(
        and(
          isNull(syncParkedEvents.resolvedAt),
          tillId === undefined ? undefined : eq(syncParkedEvents.tillId, tillId),
        ),
      )
      .orderBy(asc(syncParkedEvents.entityId), asc(syncParkedEvents.tillId));
    const total = { applied: 0, stillParked: 0 };
    for (const group of groups) {
      const source = await this.db.transaction((tx) => loadSource(tx, group.tillId));
      if (!source) continue;
      const { applied, stillParked } = await this.settler.retry(source, group.entityId);
      total.applied += applied;
      total.stillParked += stillParked;
    }
    return total;
  }
}
