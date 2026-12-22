import { Inject, Injectable, Logger } from '@nestjs/common';
import type { EventPoint, HookPayload } from '@stackpos/core';
import { hookApplies } from '@stackpos/core';
import { schema } from '@stackpos/db';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { BootModules } from './boot.js';
import { ModuleStateService } from './module-state.service.js';
import { BOOT_MODULES } from './tokens.js';

/** A transaction handle the bus writes durable jobs with. */
export type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

/** An inline handler run, queued until the transaction commits. */
export type QueuedHandler = () => Promise<void>;

/**
 * Routes core events to module handlers (spec 0004, event bus). Reached only through
 * `UnitOfWork`, so `emit` always runs inside a transaction. For each loaded module's handler on the
 * point (scope and branch on): a durable one gets a `jobs` row written with the transaction; an
 * inline one is queued and runs after commit, its failures logged as `hook.failed` and swallowed.
 */
@Injectable()
export class EventBus {
  private readonly logger = new Logger('Hooks');

  constructor(
    @Inject(BOOT_MODULES) private readonly boot: BootModules,
    private readonly state: ModuleStateService,
  ) {}

  async emit<P extends HookPayload>(
    tx: Transaction,
    queue: QueuedHandler[],
    point: EventPoint<P>,
    payload: P,
  ): Promise<void> {
    const state = this.state.current();
    for (const module of this.boot.modules) {
      const key = module.definition.key;
      if (!state.isEnabledFor(key, payload.branchId)) continue;
      for (const handler of module.events) {
        if (handler.point.name !== point.name) continue;
        if (!hookApplies(key, handler.scope ?? 'own', payload)) continue;
        if (handler.durable) {
          await tx.insert(schema.jobs).values({
            type: `hook:${key}.${handler.name}`,
            status: 'queued',
            params: { point: point.name, payload },
          });
          continue;
        }
        queue.push(async () => {
          try {
            const settings = this.state.current().effectiveSettings(module.definition, payload.branchId);
            await handler.handle(payload, { settings, logger: this.logger });
          } catch (error) {
            this.logger.error(
              { event: 'hook.failed', module: key, point: point.name, handler: handler.name, error },
              `Event handler ${key}.${handler.name} failed`,
            );
          }
        });
      }
    }
  }
}
