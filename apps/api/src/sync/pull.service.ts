import { Readable } from 'node:stream';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  safeCount,
  tillErrorCodes,
  toTimestamp,
  type BranchId,
  type OrderId,
  type SyncPullLine,
  type SyncPullRequest,
  type TillId,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { eq, sql } from 'drizzle-orm';
import type pg from 'pg';
import Cursor from 'pg-cursor';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import type { TillRow } from '../tills/till-guard.js';
import { poolOf } from './pool.js';
import { pullTables } from './pull-tables.js';
import { healthColumns } from './push.service.js';

/** More would starve everyone else of database connections. */
export const MAX_PULLS = 5;
/** What a till that was turned away waits. */
export const PULL_RETRY_SECONDS = 5;
/** A long transaction holds back every till's cursor, so a pull that drags on is cut off. */
const PULL_DEADLINE_MS = 5 * 60_000;
const ROWS_PER_READ = 500;
/** A `row_version` is an `xid8`; anything else a till sends as its cursor gets it everything. */
const CURSOR = /^\d{1,19}$/;

interface PullStart {
  readonly epoch: string;
  readonly cursor: string;
  readonly full: boolean;
}

/** Sends a till everything that changed since its cursor, read from one snapshot (spec 0008, *Pull*). */
@Injectable()
export class PullService {
  private readonly logger = new Logger('Sync');
  private active = 0;

  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** The NDJSON stream. It ends early, without its `end` line, when anything goes wrong. */
  async pull(till: TillRow, request: SyncPullRequest): Promise<Readable> {
    if (this.active >= MAX_PULLS) {
      throw new ApiError(HttpStatus.SERVICE_UNAVAILABLE, tillErrorCodes.pullBusy, 'Too many tills are syncing');
    }
    this.active += 1;
    let client: pg.PoolClient | undefined;
    try {
      await this.db
        .update(schema.tills)
        .set(healthColumns(request.health, request.envelope.protocolVersion))
        .where(eq(schema.tills.id, till.id));
      client = await poolOf(this.db).connect();
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const start = await this.begin(client, request);
      return this.stream(client, till, request, start);
    } catch (error) {
      this.active -= 1;
      client?.release(true);
      throw error;
    }
  }

  /** The first read of the transaction, which fixes its snapshot. */
  private async begin(client: pg.PoolClient, request: SyncPullRequest): Promise<PullStart> {
    const { rows } = await client.query<{ epoch: string | null; cursor: string }>(
      `SELECT pg_snapshot_xmin(pg_current_snapshot())::text AS cursor, (SELECT pull_epoch FROM business) AS epoch`,
    );
    const [row] = rows;
    if (!row || row.epoch === null) {
      throw new ApiError(HttpStatus.CONFLICT, tillErrorCodes.notSetUp, 'The business is not set up yet');
    }
    const full = request.cursor === undefined || !CURSOR.test(request.cursor) || request.epoch !== row.epoch;
    return { epoch: row.epoch, cursor: row.cursor, full };
  }

  private stream(client: pg.PoolClient, till: TillRow, request: SyncPullRequest, start: PullStart): Readable {
    const stream = Readable.from(this.lines(client, till, request, start), { objectMode: false });
    const deadline = setTimeout(() => stream.destroy(new Error('the pull took too long')), PULL_DEADLINE_MS);
    deadline.unref();
    let released = false;
    // `close` always comes, also when the till hangs up before the first line is read.
    stream.once('close', () => {
      if (released) return;
      released = true;
      clearTimeout(deadline);
      this.active -= 1;
      // Dropping the connection also ends a query that is still running.
      client.release(!stream.readableEnded);
    });
    stream.on('error', (error) =>
      this.logger.warn({ event: 'sync.pull_failed', tillId: till.id, error }, 'A pull broke off'),
    );
    return stream;
  }

  private async *lines(
    client: pg.PoolClient,
    till: TillRow,
    { cursor, refreshOrderIds }: SyncPullRequest,
    start: PullStart,
  ): AsyncGenerator<string> {
    const startedAt = Date.now();
    yield line({ type: 'start', epoch: start.epoch, full: start.full, serverTime: toTimestamp(new Date()) });

    const refresh = await this.refreshStates(client, till.id, till.branchId, refreshOrderIds);
    for (const [orderId, state] of refresh) yield line({ type: 'order', orderId, state });
    const idsIn = (wanted: string) => [...refresh].filter(([, state]) => state === wanted).map(([id]) => id);
    const parameters = [start.full ? '0' : cursor, till.branchId, idsIn('sent'), idsIn('parked')];

    let rowCount = 0;
    for (const table of pullTables) {
      const reader = client.query(new Cursor<Record<string, unknown>>(table.text, parameters));
      for (;;) {
        const rows = await reader.read(ROWS_PER_READ);
        if (rows.length === 0) break;
        rowCount += rows.length;
        yield rows.map((raw) => line({ type: 'row', table: table.name, row: table.toRow(raw) })).join('');
      }
      await reader.close();
    }
    await client.query('COMMIT');
    await this.db
      .update(schema.tills)
      .set({ lastPullAt: sql`now()` })
      .where(eq(schema.tills.id, till.id));
    yield line({ type: 'end', cursor: start.cursor, rowCount: safeCount(rowCount) });
    this.logger.log(
      { event: 'sync.pull', tillId: till.id, till: till.code, full: start.full, rowCount, ms: Date.now() - startedAt },
      'Answered a pull',
    );
  }

  /** What to say about each order the till asked to have whole. */
  private async refreshStates(
    client: pg.PoolClient,
    tillId: TillId,
    branchId: BranchId,
    ids: readonly OrderId[],
  ): Promise<Map<OrderId, 'sent' | 'parked' | 'missing'>> {
    if (ids.length === 0) return new Map();
    const { rows } = await client.query<{ id: OrderId; here: boolean; parked: boolean }>(
      `SELECT asked.id,
         EXISTS (SELECT 1 FROM orders o WHERE o.id = asked.id AND o.branch_id = $2) AS here,
         EXISTS (
           SELECT 1 FROM sync_parked_events p JOIN tills t ON t.id = p.till_id
           WHERE p.entity_id = asked.id AND p.resolved_at IS NULL AND (t.id = $3 OR t.replaced_by_till_id = $3)
         ) AS parked
       FROM unnest($1::uuid[]) AS asked(id)`,
      [ids, branchId, tillId],
    );
    return new Map(rows.map((row) => [row.id, row.parked ? 'parked' : row.here ? 'sent' : 'missing']));
  }
}

const line = (value: SyncPullLine) => `${JSON.stringify(value)}\n`;
