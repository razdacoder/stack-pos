import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  tillErrorCodes,
  toTimestamp,
  type EntityId,
  type OrderId,
  type OrderSyncState,
  type SyncPushRequest,
  type SyncPushResponse,
  type TillEvent,
  type TillHealth,
  type TillId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { TillRow } from '../tills/till-guard.js';
import type { SourceTill } from './applier.js';
import { EventSettler, type SettledOutcome } from './event-settler.js';
import { loadSource } from './source-till.js';

const { business, tills, orders } = schema;

/** The till columns that come from its last health report. */
export function healthColumns(health: TillHealth, protocolVersion: number) {
  return {
    appVersion: health.appVersion,
    os: health.os,
    protocolVersion,
    unsentCount: health.unsentCount,
    oldestUnsentAt: health.oldestUnsentAt === undefined ? null : new Date(health.oldestUnsentAt),
    clockDriftMs: health.clockDriftMs ?? null,
  };
}

/** The pull epoch: it changes when the server was restored from a backup. */
export async function currentEpoch(db: Database): Promise<string> {
  const [row] = await db.select({ epoch: business.pullEpoch }).from(business);
  if (!row) throw new ApiError(HttpStatus.CONFLICT, tillErrorCodes.notSetUp, 'The business is not set up yet');
  return row.epoch;
}

/** Takes in what tills send (spec 0008, *Push*). */
@Injectable()
export class PushService {
  private readonly logger = new Logger('Sync');

  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly settler: EventSettler,
  ) {}

  async push(till: TillRow, { envelope, health, epoch, events }: SyncPushRequest): Promise<SyncPushResponse> {
    const startedAt = Date.now();
    const source = await this.sourceFor(till, envelope.tillId);
    const serverEpoch = await currentEpoch(this.db);
    if (epoch !== serverEpoch) {
      throw new ApiError(HttpStatus.CONFLICT, tillErrorCodes.epochChanged, 'The server was restored from a backup', {
        epoch: serverEpoch,
      });
    }
    await this.db
      .update(tills)
      .set({ ...healthColumns(health, envelope.protocolVersion), lastPushAt: sql`now()` })
      .where(eq(tills.id, till.id));

    const outcomes = new Map<string, SettledOutcome>();
    // Ascending order IDs, so two pushes never wait for each other's orders in a circle.
    for (const [entityId, group] of groupByEntity(events)) {
      for (const [id, outcome] of await this.settler.push(source, entityId, group)) outcomes.set(id, outcome);
    }
    this.logPush(till, outcomes, Date.now() - startedAt);
    return {
      results: events.map((event) => ({ eventId: event.id, outcome: outcomes.get(event.id) ?? 'retry' })),
      orders: await this.statesOf(source, events),
      epoch: serverEpoch,
      serverTime: toTimestamp(new Date()),
    };
  }

  /** A batch may speak for the till that sent it, or for one this machine was before. */
  private async sourceFor(till: TillRow, named: TillId): Promise<SourceTill> {
    if (named !== till.id) {
      const [old] = await this.db
        .select({ id: tills.id })
        .from(tills)
        .where(and(eq(tills.id, named), eq(tills.replacedByTillId, till.id)));
      if (!old) throw new ApiError(HttpStatus.FORBIDDEN, tillErrorCodes.tillMismatch, 'These sales are another till’s');
    }
    const source = await this.db.transaction((tx) => loadSource(tx, named));
    if (!source) throw new Error(`till ${named} vanished during a push`);
    return source;
  }

  private statesOf(source: SourceTill, events: readonly TillEvent[]): Promise<OrderSyncState[]> {
    const ids = [...new Set(events.filter((e) => e.entity === 'order').map((e) => e.entityId as string as OrderId))];
    if (ids.length === 0) return Promise.resolve([]);
    return this.db
      .select({
        orderId: orders.id,
        status: orders.status,
        revision: orders.revision,
        heldByTillId: orders.heldByTillId,
      })
      .from(orders)
      .where(and(inArray(orders.id, ids), eq(orders.branchId, source.branchId)))
      .orderBy(asc(orders.id))
      .then((rows) =>
        rows.map(({ heldByTillId, ...row }) => ({ ...row, ...(heldByTillId === null ? {} : { heldByTillId }) })),
      );
  }

  private logPush(till: TillRow, outcomes: ReadonlyMap<string, SettledOutcome>, ms: number): void {
    const counts: Partial<Record<SettledOutcome, number>> = {};
    for (const outcome of outcomes.values()) counts[outcome] = (counts[outcome] ?? 0) + 1;
    this.logger.log({ event: 'sync.push', tillId: till.id, till: till.code, ...counts, ms }, 'Took in a push');
  }
}

function groupByEntity(events: readonly TillEvent[]): [EntityId, TillEvent[]][] {
  const groups = new Map<EntityId, TillEvent[]>();
  for (const event of events) groups.set(event.entityId, [...(groups.get(event.entityId) ?? []), event]);
  return [...groups]
    .map(([id, group]): [EntityId, TillEvent[]] => [id, group.toSorted((a, b) => a.seq - b.seq)])
    .toSorted(([a], [b]) => (a < b ? -1 : 1));
}
