import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  toPricedOrder,
  ValueError,
  verifyPricedOrder,
  type EntityId,
  type OrderId,
  type OrderItemId,
  type OrderRows,
  type PricedLine,
  type PricedOrder,
  type StoredOrderRows,
  type SyncEventId,
  type TillId,
  type VerifyResult,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, asc, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { BootModules } from '../module-system/boot.js';
import type { Transaction } from '../module-system/event-bus.js';
import { BOOT_MODULES } from '../module-system/tokens.js';
import { UnitOfWork } from '../module-system/unit-of-work.js';
import type { ApplyContext } from './applier.js';
import { writeConflictOnce } from './conflicts.js';
import { EventRejected } from './failures.js';
import { lockEntity } from './lock-entity.js';

/** More than this says nothing new, and a conflict row should stay readable. */
const MAX_DIFFERENCES = 50;

const { orders, orderItems, orderItemModifiers, orderItemTaxes, orderDiscounts, syncReceipts } = schema;

/**
 * Rechecks the prices of what tills send (spec 0006, *Server recheck*; spec 0008, AC-13). The till's figures always
 * stay: they are on the customer's receipt. A difference becomes a `pricing_mismatch` conflict.
 */
@Injectable()
export class PriceRecheck {
  private readonly logger = new Logger('Sync');
  private readonly chargeKeys: ReadonlySet<string>;

  constructor(
    @Inject(BOOT_MODULES) boot: BootModules,
    private readonly work: UnitOfWork,
  ) {
    this.chargeKeys = new Set(boot.registry.flatMap((m) => (m.definition.charges ?? []).map((step) => step.key)));
  }

  /** Checks an order as its event carried it. True when it wrote, or already had, a conflict. */
  async check({ tx, till, eventId, entity, entityId }: ApplyContext, rows: OrderRows): Promise<boolean> {
    let priced: PricedOrder;
    try {
      priced = toPricedOrder(rows);
    } catch (error) {
      if (error instanceof ValueError) {
        throw new EventRejected('payload_invalid', 'The rows do not form a priced order.');
      }
      throw error;
    }
    const result = await this.verify(tx, priced);
    return this.settle(tx, rows.order.id, { tillId: till.id, eventId, entity, entityId }, result);
  }

  /** Checks the orders that could not be checked before: all of them, or the returns of one original order. */
  async recheckOwed(originalOrderId?: OrderId): Promise<void> {
    const owed = await this.work.run((tx) =>
      tx
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            isNotNull(orders.pricingUnverified),
            originalOrderId === undefined ? undefined : eq(orders.originalOrderId, originalOrderId),
          ),
        )
        .orderBy(asc(orders.id)),
    );
    for (const { id } of owed) {
      try {
        await this.work.run((tx) => this.recheckStored(tx, id));
      } catch (error) {
        this.logger.error({ event: 'sync.recheck_failed', orderId: id, error }, 'Could not recheck an order');
      }
    }
  }

  private async recheckStored(tx: Transaction, orderId: OrderId): Promise<void> {
    await lockEntity(tx, orderId);
    const rows = await loadRows(tx, orderId);
    if (!rows || rows.order.pricingUnverified === null) return;
    // Its original line was dropped as a missing reference, so there is nothing to check it against, now or later.
    const orphan = rows.items.some((item) => item.quantityMilli < 0 && item.originalItemId === null);
    if (orphan) return;
    const result = await this.verify(tx, toPricedOrder(rows));
    if (result.ok === 'unverifiable') return;
    const entityId = orderId as string as EntityId;
    const [receipt] = await tx
      .select({ eventId: syncReceipts.eventId, tillId: syncReceipts.tillId })
      .from(syncReceipts)
      .where(and(eq(syncReceipts.entityId, entityId), inArray(syncReceipts.eventType, ['order.saved', 'order.edited'])))
      .orderBy(desc(syncReceipts.eventId))
      .limit(1);
    if (!receipt) return;
    await this.settle(tx, orderId, { ...receipt, entity: 'order', entityId }, result);
  }

  private async verify(tx: Transaction, priced: PricedOrder): Promise<VerifyResult> {
    const originals = await loadOriginals(
      tx,
      priced.lines.flatMap((line) => (line.originalItemId === undefined ? [] : [line.originalItemId])),
    );
    return verifyPricedOrder(priced, { originals, chargeKeys: this.chargeKeys });
  }

  private async settle(
    tx: Transaction,
    orderId: OrderId,
    source: { tillId: TillId; eventId: SyncEventId; entity: string; entityId: EntityId },
    result: VerifyResult,
  ): Promise<boolean> {
    await tx
      .update(orders)
      .set({ pricingUnverified: result.ok === 'unverifiable' ? result.reason : null })
      .where(eq(orders.id, orderId));
    if (result.ok !== false) return false;
    this.logger.warn(
      { event: 'sync.pricing_mismatch', orderId, tillId: source.tillId, differences: result.differences.length },
      'A till priced an order differently',
    );
    await writeConflictOnce(tx, source, 'pricing_mismatch', {
      differences: result.differences.slice(0, MAX_DIFFERENCES),
      differenceCount: result.differences.length,
    });
    return true;
  }
}

type LoadedRows = StoredOrderRows & {
  order: typeof orders.$inferSelect;
  items: (typeof orderItems.$inferSelect)[];
};

/** An order's stored rows, without the ones an edit removed. */
async function loadRows(tx: Transaction, orderId: OrderId): Promise<LoadedRows | undefined> {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId));
  if (!order) return undefined;
  const items = await tx
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(orderItems.lineNo));
  const ids = items.map((item) => item.id);
  const [modifiers, taxes] =
    ids.length === 0
      ? [[], []]
      : [
          await tx
            .select()
            .from(orderItemModifiers)
            .where(and(inArray(orderItemModifiers.orderItemId, ids), isNull(orderItemModifiers.removedAt)))
            .orderBy(asc(orderItemModifiers.id)),
          await tx
            .select()
            .from(orderItemTaxes)
            .where(and(inArray(orderItemTaxes.orderItemId, ids), isNull(orderItemTaxes.removedAt)))
            .orderBy(asc(orderItemTaxes.id)),
        ];
  const discounts = await tx
    .select()
    .from(orderDiscounts)
    .where(and(eq(orderDiscounts.orderId, orderId), isNull(orderDiscounts.removedAt)))
    .orderBy(asc(orderDiscounts.id));
  return { order, items, modifiers, taxes, discounts };
}

/** The sold lines that returned lines point at, by their ID, as they were priced. */
async function loadOriginals(
  tx: Transaction,
  itemIds: readonly OrderItemId[],
): Promise<ReadonlyMap<string, PricedLine>> {
  if (itemIds.length === 0) return new Map();
  const owners = await tx
    .selectDistinct({ orderId: orderItems.orderId })
    .from(orderItems)
    .where(inArray(orderItems.id, [...itemIds]));
  const wanted = new Set<string>(itemIds);
  const found = new Map<string, PricedLine>();
  for (const { orderId } of owners) {
    const rows = await loadRows(tx, orderId);
    if (!rows) continue;
    for (const line of toPricedOrder(rows).lines) if (wanted.has(line.itemId)) found.set(line.itemId, line);
  }
  return found;
}
