import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import type { BootModules } from '../module-system/boot.js';
import { BOOT_MODULES } from '../module-system/tokens.js';
import { ParkedEvents } from './parked.service.js';
import { poolOf } from './pool.js';
import { PriceRecheck } from './price-recheck.service.js';

const DAY_MS = 24 * 3_600_000;
/** Lets one process at a time do the work: `sync` in ASCII. */
const MAINTENANCE_LOCK = 0x73796e63;
/** A receipt outlives the time a till keeps its events, so a resend is always recognised. */
const RECEIPT_DAYS = 90;

/** Keeps sync tidy after start and once a day (spec 0008, *Maintenance*). */
@Injectable()
export class SyncMaintenance implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('Sync');
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> = Promise.resolve();

  constructor(
    @Inject(BOOT_MODULES) private readonly boot: BootModules,
    @InjectDrizzle() private readonly db: Database,
    private readonly parked: ParkedEvents,
    private readonly prices: PriceRecheck,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.boot.live) return;
    this.start();
    this.timer = setInterval(() => this.start(), DAY_MS);
    this.timer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  private start(): void {
    this.running = this.run().catch((error: unknown) =>
      this.logger.error({ event: 'sync.maintenance_failed', error }, 'Sync maintenance failed'),
    );
  }

  /** Does nothing when another process is already at it. */
  async run(): Promise<void> {
    const client = await poolOf(this.db).connect();
    try {
      const { rows } = await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock($1) AS ok', [MAINTENANCE_LOCK]);
      if (!rows[0]?.ok) return;
      try {
        await this.parked.retry();
        await this.prices.recheckOwed();
        await this.pruneReceipts();
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [MAINTENANCE_LOCK]);
      }
    } finally {
      client.release();
    }
  }

  /** Forgets old receipts of orders that are unknown or long closed. Never one of an event that is still parked. */
  private async pruneReceipts(): Promise<void> {
    await this.db.execute(sql`
      DELETE FROM sync_receipts r
      WHERE r.received_at < now() - make_interval(days => ${RECEIPT_DAYS})
        AND NOT EXISTS (
          SELECT 1 FROM sync_parked_events p WHERE p.event_id = r.event_id AND p.resolved_at IS NULL
        )
        AND NOT EXISTS (
          SELECT 1 FROM orders o
          WHERE o.id = r.entity_id
            AND coalesce(o.completed_at, o.voided_at, 'infinity') >= now() - make_interval(days => ${RECEIPT_DAYS})
        )`);
  }
}
