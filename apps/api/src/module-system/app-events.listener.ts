import {
  Inject,
  Injectable,
  Logger,
  type BeforeApplicationShutdown,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { schema } from '@stackpos/db';
import { eq, max } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';
import { ENV } from '../config/env.module.js';
import type { Env } from '../config/env.js';
import type { Database } from '../database/database.js';
import type { BootModules } from './boot.js';
import { ModuleStateService } from './module-state.service.js';
import { ProcessLifecycle } from './process-lifecycle.js';
import { BOOT_MODULES } from './tokens.js';

/** The Postgres channel both roles listen on (spec 0001). */
export const APP_EVENTS_CHANNEL = 'app_events';
/** How often a process checks whether it missed a restart (spec 0004, self heal). */
export const SELF_HEAL_MS = 60_000;
const RECONNECT_MS = 2_000;

const appEventSchema = z.object({ type: z.string() });

/**
 * Listens on `app_events` in both roles (spec 0004): `modules.changed` reloads the live state,
 * `system.restart` starts the graceful exit. On every (re)connect and once a minute it runs the self
 * heal check: when the live loaded set differs from boot's and a restart was requested after this
 * process started, it exits too. The same rows always give the same set, so this cannot loop.
 */
@Injectable()
export class AppEventsListener implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('AppEvents');
  private client: pg.Client | undefined;
  private healTimer: NodeJS.Timeout | undefined;
  private reconnectTimer: NodeJS.Timeout | undefined;
  private closing = false;
  private startedAt = new Date();

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(BOOT_MODULES) private readonly boot: BootModules,
    @InjectDrizzle() private readonly db: Database,
    private readonly state: ModuleStateService,
    private readonly lifecycle: ProcessLifecycle,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.boot.live) return;
    // The database clock, so the restart audit row and the start time compare on one clock.
    const now = await this.db
      .execute<{ now: Date }>('select now() as now')
      .then((r) => r.rows[0]?.now)
      .catch(() => undefined);
    if (now) this.startedAt = new Date(now);
    await this.connect();
    this.healTimer = setInterval(() => void this.selfHeal(), SELF_HEAL_MS);
    this.healTimer.unref();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.closing = true;
    clearInterval(this.healTimer);
    clearTimeout(this.reconnectTimer);
    const client = this.client;
    this.client = undefined;
    await client?.end().catch(() => undefined);
  }

  private async connect(): Promise<void> {
    if (this.closing) return;
    const client = new pg.Client({ connectionString: this.env.DATABASE_URL });
    client.on('error', (error) => this.dropped(client, error));
    client.on('end', () => this.dropped(client));
    client.on('notification', (message) => this.handle(message.payload));
    try {
      await client.connect();
      await client.query(`LISTEN ${APP_EVENTS_CHANNEL}`);
      this.client = client;
      await this.selfHeal();
    } catch (error) {
      this.dropped(client, error);
    }
  }

  private dropped(client: pg.Client, error?: unknown): void {
    if (this.closing || (this.client !== undefined && this.client !== client)) return;
    if (error !== undefined) this.logger.warn({ event: 'app_events.disconnected', error });
    this.client = undefined;
    client.removeAllListeners();
    void client.end().catch(() => undefined);
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => void this.connect(), RECONNECT_MS);
    this.reconnectTimer.unref();
  }

  private handle(payload: string | undefined): void {
    let type: string;
    try {
      type = appEventSchema.parse(JSON.parse(payload ?? '')).type;
    } catch {
      return;
    }
    if (type === 'modules.changed') {
      this.state.reload().catch((error: unknown) => this.logger.warn({ event: 'modules.refresh_failed', error }));
    } else if (type === 'system.restart') {
      this.lifecycle.exit('system.restart');
    }
  }

  /** Exits when the loaded set is stale and a restart was requested since this process started. */
  async selfHeal(): Promise<void> {
    try {
      const { state } = await this.state.reload();
      if (!this.state.restartRequired(state)) return;
      const [row] = await this.db
        .select({ at: max(schema.auditLog.occurredAt) })
        .from(schema.auditLog)
        .where(eq(schema.auditLog.action, 'system.restart'));
      if (row?.at && row.at > this.startedAt) this.lifecycle.exit('self_heal');
    } catch (error) {
      this.logger.warn({ event: 'modules.self_heal_failed', error });
    }
  }
}
