import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { ModuleState } from '@stackpos/core';
import type { Database } from '../database/database.js';
import type { BootModules } from './boot.js';
import { loadModuleSnapshot, type ModuleSnapshot } from './load-state.js';
import { BOOT_MODULES } from './tokens.js';

/** How often the live state is read again when no `modules.changed` notice arrives. */
export const LIVE_REFRESH_MS = 5_000;

/**
 * The live module state (spec 0004, two states kept apart). Boot's state fixes which features are
 * wired in; this one follows the database, so a branch switch applies at once and a business level
 * change shows as `restartRequired`. Rebuilt after every management PUT, on `modules.changed`, and
 * every 5 s.
 */
@Injectable()
export class ModuleStateService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Modules');
  private snapshot: ModuleSnapshot;
  private timer: NodeJS.Timeout | undefined;
  private requested = 0;
  private applied = 0;

  constructor(
    @Inject(BOOT_MODULES) private readonly boot: BootModules,
    @InjectDrizzle() private readonly db: Database,
  ) {
    this.snapshot = { state: boot.state, rows: [] };
  }

  async onModuleInit(): Promise<void> {
    if (!this.boot.live) return;
    await this.reload().catch((error: unknown) => this.logger.warn({ event: 'modules.refresh_failed', error }));
    this.timer = setInterval(() => {
      this.reload().catch((error: unknown) => this.logger.warn({ event: 'modules.refresh_failed', error }));
    }, LIVE_REFRESH_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** The last state read; cheap, for per request checks. */
  current(): ModuleState {
    return this.snapshot.state;
  }

  /** The last state read plus its rows. */
  currentSnapshot(): ModuleSnapshot {
    return this.snapshot;
  }

  /** Reads the database again. An older read finishing late never replaces a newer one. */
  async reload(): Promise<ModuleSnapshot> {
    if (!this.boot.live) return this.snapshot;
    const ticket = ++this.requested;
    const next = await loadModuleSnapshot(this.db, {
      definitions: this.boot.registry.map((m) => m.definition),
      gate: this.boot.gate,
    });
    if (ticket > this.applied) {
      this.applied = ticket;
      this.snapshot = next;
    }
    return this.snapshot;
  }

  /** The keys this process wired in at boot. */
  bootLoaded(): string[] {
    return this.boot.modules.map((m) => m.definition.key);
  }

  /** True when the live loaded set (minus modules that failed to wire in) differs from boot's. */
  restartRequired(state: ModuleState = this.snapshot.state): boolean {
    const failed = new Set(this.boot.loadFailed.map((f) => f.key));
    const intended = state.loaded.filter((key) => !failed.has(key));
    return intended.join(',') !== this.bootLoaded().join(',');
  }
}
