import { Injectable, Logger, type INestApplicationContext } from '@nestjs/common';

/** Hard limit for a graceful exit; past it the process exits anyway. */
export const EXIT_DEADLINE_MS = 10_000;

/**
 * Ends the process for a restart (spec 0004, Restart): closes the app (Fastify finishes in flight
 * requests, the jobs runner its current job) with a 10 s deadline, then exits with code 0, so the
 * Compose restart policy brings it back with the new loaded set. `main.ts` attaches the app; without
 * one (tests) the request is only recorded.
 */
@Injectable()
export class ProcessLifecycle {
  private readonly logger = new Logger('Lifecycle');
  private app: INestApplicationContext | undefined;
  private reason: string | null = null;

  attach(app: INestApplicationContext): void {
    this.app = app;
  }

  /** Why an exit was requested, or null. */
  exitRequested(): string | null {
    return this.reason;
  }

  /** Starts the graceful exit once; later calls do nothing. */
  exit(reason: string): void {
    if (this.reason !== null) return;
    this.reason = reason;
    this.logger.log({ event: 'process.exit', reason }, `Exiting for ${reason}`);
    const app = this.app;
    if (!app) return;
    setTimeout(() => process.exit(0), EXIT_DEADLINE_MS).unref();
    void app
      .close()
      .catch((error: unknown) => this.logger.error({ event: 'process.close_failed', error }))
      .finally(() => process.exit(0));
  }
}
