import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { EventPoint, HookPayload } from '@stackpos/core';
import type { Database } from '../database/database.js';
import { EventBus, type QueuedHandler, type Transaction } from './event-bus.js';

/** The transaction scoped event emitter a unit of work hands its callback. */
export interface TransactionEvents {
  emit<P extends HookPayload>(point: EventPoint<P>, payload: P): Promise<void>;
}

/**
 * A transaction that can fire module events (spec 0004, unit of work). Drizzle has no after commit
 * hook, so writers that fire events use `run`: durable handlers are written inside the transaction,
 * inline handlers run only after it commits, and a throw (rollback) drops them all.
 */
@Injectable()
export class UnitOfWork {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly bus: EventBus,
  ) {}

  async run<T>(work: (tx: Transaction, events: TransactionEvents) => Promise<T>): Promise<T> {
    const queue: QueuedHandler[] = [];
    const result = await this.db.transaction((tx) =>
      work(tx, { emit: (point, payload) => this.bus.emit(tx, queue, point, payload) }),
    );
    for (const handler of queue) await handler();
    return result;
  }
}
