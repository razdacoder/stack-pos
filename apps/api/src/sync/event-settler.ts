import { Inject, Injectable, Logger } from '@nestjs/common';
import type { EntityId, OrderId, SyncEventId, TillEvent } from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { BootModules } from '../module-system/boot.js';
import type { Transaction } from '../module-system/event-bus.js';
import { ModuleStateService } from '../module-system/module-state.service.js';
import { BOOT_MODULES } from '../module-system/tokens.js';
import { UnitOfWork, type TransactionEvents } from '../module-system/unit-of-work.js';
import { OrderWorkflow } from '../orders/order-workflow.service.js';
import type { ApplyContext, ApplyOutcome, SourceTill, SyncApplier } from './applier.js';
import { resolveConflicts, writeConflictOnce } from './conflicts.js';
import { DrawerApplier } from './drawer-applier.js';
import { classifyFailure, EventRejected, type ParkReason } from './failures.js';
import { lockEntity } from './lock-entity.js';
import { OrderAppliers } from './order-appliers.js';
import { PriceRecheck } from './price-recheck.service.js';
import { loadSource } from './source-till.js';

/** What the server answers for one event. */
export type SettledOutcome = ApplyOutcome | 'parked' | 'retry';

/** A serialization failure or deadlock is tried this often before the till is asked to send again. */
const MAX_TRIES = 3;

/** What a retry of parked events came to. */
export interface RetryResult {
  applied: number;
  stillParked: number;
}

type Item = Omit<TillEvent, 'seq' | 'type'> & { readonly seq: number; readonly type: string };

/** Where a group of events is, so a failure can be pinned on the event that caused it. */
interface Progress {
  /** The event being worked on. */
  at: number;
}

interface Stop {
  /** Events from here on are parked, not applied. */
  readonly from: number;
  readonly reason: ParkReason;
}

const { syncReceipts, syncParkedEvents, syncConflicts } = schema;

/**
 * Settles the events of one order at a time (spec 0008, *Push*): each is applied, or parked with everything that
 * follows it. An event's receipt and its effects commit together, so nothing is ever applied twice.
 */
@Injectable()
export class EventSettler {
  private readonly logger = new Logger('Sync');
  private readonly appliers: ReadonlyMap<string, { applier: SyncApplier; module: string | undefined }>;

  constructor(
    @Inject(BOOT_MODULES) boot: BootModules,
    private readonly modules: ModuleStateService,
    private readonly work: UnitOfWork,
    private readonly workflow: OrderWorkflow,
    private readonly prices: PriceRecheck,
    orders: OrderAppliers,
    drawer: DrawerApplier,
  ) {
    const appliers = new Map<string, { applier: SyncApplier; module: string | undefined }>();
    for (const applier of [...orders.all, drawer.applier]) appliers.set(applier.type, { applier, module: undefined });
    for (const { definition, syncAppliers = [] } of boot.registry) {
      for (const applier of syncAppliers) {
        if (!applier.type.startsWith(`${definition.key}.`) || appliers.has(applier.type)) {
          throw new Error(
            `Module ${definition.key} registers a sync applier with a bad or taken type: ${applier.type}`,
          );
        }
        appliers.set(applier.type, { applier, module: definition.key });
      }
    }
    this.appliers = appliers;
  }

  /** Settles one order's new events, given in `seq` order, then whatever was waiting for that order. */
  async push(source: SourceTill, entityId: EntityId, events: readonly Item[]): Promise<Map<string, SettledOutcome>> {
    const outcome = await this.attempt(entityId, (tx, bus, progress, stop) =>
      this.pushOnce(tx, bus, progress, stop, source, entityId, events),
    );
    if (!outcome) return new Map(events.map((event) => [event.id, 'retry' as const]));
    for (const { event, reason } of outcome.parked) {
      this.logger.warn(
        { event: 'sync.parked', tillId: source.id, eventId: event.id, type: event.type, code: reason.code },
        'Parked a till event',
      );
    }
    if (outcome.saved) await this.afterSaved(entityId);
    return outcome.results;
  }

  /**
   * Tries one till's parked events for one order again, oldest first, up to the first that still fails. Then
   * whatever was waiting for that order.
   */
  async retry(source: SourceTill, entityId: EntityId): Promise<RetryResult> {
    const outcome = await this.attempt(entityId, (tx, bus, progress, stop) =>
      this.retryOnce(tx, bus, progress, stop, source, entityId),
    );
    if (!outcome) return { applied: 0, stillParked: await this.countParked(source, entityId) };
    if (outcome.saved) await this.afterSaved(entityId);
    return { applied: outcome.applied, stillParked: outcome.stillParked };
  }

  /** An order arrived: events that needed it can go on, and returns of it can be price checked. */
  private async afterSaved(entityId: EntityId): Promise<void> {
    try {
      const waiting = await this.work.run((tx) =>
        tx
          .selectDistinct({ entityId: syncParkedEvents.entityId, tillId: syncParkedEvents.tillId })
          .from(syncParkedEvents)
          .where(and(eq(syncParkedEvents.waitsForId, entityId), isNull(syncParkedEvents.resolvedAt))),
      );
      for (const row of waiting) {
        const source = await this.work.run((tx) => loadSource(tx, row.tillId));
        if (source) await this.retry(source, row.entityId);
      }
      await this.prices.recheckOwed(entityId as string as OrderId);
    } catch (error) {
      // The order itself is stored. Maintenance tries the rest again.
      this.logger.error({ event: 'sync.follow_up_failed', entityId, error }, 'Could not retry events that waited');
    }
  }

  /**
   * Runs a group in one transaction. When an event can't be applied, rolls back and runs again with that event and
   * the rest parked. Undefined when the database is having trouble: nothing was written, and the till sends again.
   */
  private async attempt<T>(
    entityId: EntityId,
    run: (tx: Transaction, bus: TransactionEvents, progress: Progress, stop: Stop | undefined) => Promise<T>,
  ): Promise<T | undefined> {
    let stop: Stop | undefined;
    let tries = 0;
    for (;;) {
      const progress: Progress = { at: 0 };
      try {
        return await this.work.run(async (tx, bus) => {
          await lockEntity(tx, entityId);
          return run(tx, bus, progress, stop);
        });
      } catch (error) {
        const failure = classifyFailure(error);
        if (failure.kind === 'transient') {
          tries += 1;
          if (failure.again && tries < MAX_TRIES) continue;
          this.logger.warn({ event: 'sync.database_busy', entityId, error }, 'The database could not take a group');
          return undefined;
        }
        if (failure.unexpected) {
          this.logger.error({ event: 'sync.apply_failed', entityId, error }, 'Applying a till event failed');
        }
        // Parking itself failed. Losing nothing matters most: let the till keep the events.
        if (stop !== undefined && progress.at >= stop.from) return undefined;
        stop = { from: progress.at, reason: failure.reason };
      }
    }
  }

  private async pushOnce(
    tx: Transaction,
    bus: TransactionEvents,
    progress: Progress,
    stop: Stop | undefined,
    source: SourceTill,
    entityId: EntityId,
    events: readonly Item[],
  ) {
    const results = new Map<string, SettledOutcome>();
    const parked: { event: Item; reason: ParkReason }[] = [];
    const group = new Group(this.workflow, bus, source, entityId);
    let behind = (await this.parkedRows(tx, source, entityId)).length > 0;

    for (const [index, event] of events.entries()) {
      progress.at = index;
      const [fresh] = await tx
        .insert(syncReceipts)
        .values({ eventId: event.id, tillId: source.id, eventType: event.type, outcome: 'applied', entityId })
        .onConflictDoNothing()
        .returning({ eventId: syncReceipts.eventId });
      if (!fresh) {
        const [known] = await tx
          .select({ outcome: syncReceipts.outcome })
          .from(syncReceipts)
          .where(eq(syncReceipts.eventId, event.id));
        results.set(event.id, (known?.outcome ?? 'applied') as SettledOutcome);
        continue;
      }
      let outcome: SettledOutcome;
      if (behind || (stop !== undefined && index >= stop.from)) {
        const reason = stop?.from === index ? stop.reason : BEHIND;
        await this.park(tx, source, event, reason);
        parked.push({ event, reason });
        outcome = 'parked';
        behind = true;
      } else {
        outcome = await this.applyOne(tx, bus, source, event);
        group.note(event);
      }
      if (outcome !== 'applied') await setOutcome(tx, event.id, outcome);
      results.set(event.id, outcome);
    }
    if (parked.length > 0) await this.flagParked(tx, source, parked);
    const last = group.lastApplied;
    if (last) {
      progress.at = events.indexOf(last);
      if (await group.finish(tx)) results.set(last.id, 'conflict');
    }
    return { results, parked, saved: group.saved };
  }

  private async retryOnce(
    tx: Transaction,
    bus: TransactionEvents,
    progress: Progress,
    stop: Stop | undefined,
    source: SourceTill,
    entityId: EntityId,
  ) {
    const rows = await this.parkedRows(tx, source, entityId);
    const group = new Group(this.workflow, bus, source, entityId);
    let applied = 0;
    for (const [index, row] of rows.entries()) {
      progress.at = index;
      if (stop !== undefined && index >= stop.from) {
        await tx
          .update(syncParkedEvents)
          .set({
            attempts: sql`${syncParkedEvents.attempts} + 1`,
            lastAttemptAt: sql`now()`,
            errorCode: stop.reason.code,
            errorMessage: stop.reason.message,
            waitsForId: stop.reason.waitsForId ?? null,
          })
          .where(eq(syncParkedEvents.eventId, row.eventId));
        break;
      }
      const event: Item = { ...row, id: row.eventId, type: row.eventType };
      const outcome = await this.applyOne(tx, bus, source, event);
      group.note(event);
      await setOutcome(tx, event.id, outcome);
      await tx
        .update(syncParkedEvents)
        .set({ resolvedAt: sql`now()`, lastAttemptAt: sql`now()`, attempts: sql`${syncParkedEvents.attempts} + 1` })
        .where(eq(syncParkedEvents.eventId, row.eventId));
      applied += 1;
    }
    if (group.lastApplied) {
      progress.at = applied - 1;
      await group.finish(tx);
    }
    const [open] = await tx
      .select({ eventId: syncParkedEvents.eventId })
      .from(syncParkedEvents)
      .where(and(eq(syncParkedEvents.entityId, entityId), isNull(syncParkedEvents.resolvedAt)))
      .limit(1);
    if (!open) await resolveConflicts(tx, entityId, 'event_parked', 'applied_on_retry');
    return { applied, stillParked: rows.length - applied, saved: group.saved };
  }

  private async applyOne(
    tx: Transaction,
    events: TransactionEvents,
    till: SourceTill,
    event: Item,
  ): Promise<ApplyOutcome> {
    const known = this.appliers.get(event.type);
    if (!known) throw new EventRejected('event_type_unknown', 'The server does not know this kind of event.');
    const payload = known.applier.schema.safeParse(event.payload);
    if (!payload.success) {
      const fields = [...new Set(payload.error.issues.map((issue) => issue.path.join('.')))].slice(0, 5);
      throw new EventRejected('payload_invalid', `The event does not fit its contract: ${fields.join(', ')}.`);
    }
    const { id: eventId, entity, entityId } = event;
    const context: ApplyContext = { tx, events, till, eventId, entity, entityId };
    const outcome = await known.applier.apply(payload.data, context);
    if (known.module !== undefined && !this.modules.current().isEnabledFor(known.module, till.branchId)) {
      const source = { tillId: till.id, eventId, entity, entityId };
      await writeConflictOnce(tx, source, 'module_disabled', { module: known.module });
      return 'conflict';
    }
    return outcome;
  }

  private async park(tx: Transaction, source: SourceTill, event: Item, reason: ParkReason): Promise<void> {
    await tx.insert(syncParkedEvents).values({
      eventId: event.id,
      tillId: source.id,
      entity: event.entity,
      entityId: event.entityId,
      seq: event.seq,
      eventType: event.type,
      payload: event.payload ?? null,
      errorCode: reason.code,
      errorMessage: reason.message,
      waitsForId: reason.waitsForId ?? null,
    });
  }

  private async flagParked(
    tx: Transaction,
    source: SourceTill,
    parked: readonly { event: Item; reason: ParkReason }[],
  ): Promise<void> {
    const [first] = parked;
    if (!first) return;
    const { id: eventId, entity, entityId } = first.event;
    await writeConflictOnce(tx, { tillId: source.id, eventId, entity, entityId }, 'event_parked', {
      errorCode: first.reason.code,
      eventTypes: parked.map(({ event }) => event.type),
    });
  }

  private parkedRows(tx: Transaction, source: SourceTill, entityId: EntityId) {
    return tx
      .select()
      .from(syncParkedEvents)
      .where(
        and(
          eq(syncParkedEvents.entityId, entityId),
          eq(syncParkedEvents.tillId, source.id),
          isNull(syncParkedEvents.resolvedAt),
        ),
      )
      .orderBy(asc(syncParkedEvents.seq));
  }

  private async countParked(source: SourceTill, entityId: EntityId): Promise<number> {
    return (await this.work.run((tx) => this.parkedRows(tx, source, entityId))).length;
  }
}

/** Why an event is parked although nothing is wrong with it. */
const BEHIND: ParkReason = { code: 'behind_parked', message: 'It waits for an earlier event of this order.' };

async function setOutcome(tx: Transaction, eventId: SyncEventId, outcome: SettledOutcome): Promise<void> {
  await tx.update(syncReceipts).set({ outcome }).where(eq(syncReceipts.eventId, eventId));
}

/** What the events of one group added up to. */
class Group {
  /** The last event that was applied; what goes wrong while finishing counts against it. */
  lastApplied: Item | undefined;
  saved = false;
  private paid = false;

  constructor(
    private readonly workflow: OrderWorkflow,
    private readonly bus: TransactionEvents,
    private readonly source: SourceTill,
    private readonly entityId: EntityId,
  ) {}

  note(event: Item): void {
    this.lastApplied = event;
    if (event.type === 'order.saved') this.saved = true;
    if (event.type === 'payment.recorded') this.paid = true;
  }

  /** Completes an order that is now paid (spec 0007). True when that flagged the last event. */
  async finish(tx: Transaction): Promise<boolean> {
    if (!this.paid || !this.lastApplied) return false;
    const eventId = this.lastApplied.id;
    const orderId = this.entityId as string as OrderId;
    await this.workflow.finishSyncedOrder(tx, this.bus, orderId, { kind: 'sync', tillId: this.source.id, eventId });
    const [flagged] = await tx
      .select({ id: syncConflicts.id })
      .from(syncConflicts)
      .where(and(eq(syncConflicts.eventId, eventId), eq(syncConflicts.reason, 'payment_mismatch')))
      .limit(1);
    if (!flagged) return false;
    await setOutcome(tx, eventId, 'conflict');
    return true;
  }
}
