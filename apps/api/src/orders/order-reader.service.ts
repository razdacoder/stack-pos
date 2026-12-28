import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import {
  orderErrorCodes,
  orderIdSchema,
  orderNumber,
  returnFlow,
  timestampSchema,
  toTimestamp,
  type OrderDetail,
  type OrderFlow,
  type OrderListItem,
  type OrdersResponse,
} from '@stackpos/core';
import { schema } from '@stackpos/db';
import { and, asc, desc, eq, inArray, isNull, lt, or, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../database/database.js';
import { ApiError } from '../errors/api-error.js';
import { decodeCursor, encodeCursor } from '../http/cursor.js';
import type { BootModules } from '../module-system/boot.js';
import { BOOT_MODULES } from '../module-system/tokens.js';

const PAGE_SIZE = 50;

const { orders, orderItems, orderItemTaxes, orderStatusEvents, payments, branches, tills, users, business } = schema;

const cursorPosition = z.tuple([timestampSchema, orderIdSchema]);

/** Orders as the dashboard shows them, newest first (spec 0009, AC-22). Reads only; `OrderWorkflow` writes. */
@Injectable()
export class OrderReader {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    @Inject(BOOT_MODULES) private readonly boot: BootModules,
  ) {}

  async list(cursor?: string): Promise<OrdersResponse> {
    const after = cursor === undefined ? undefined : decodeCursor(cursor, cursorPosition);
    const before = after && new Date(after[0]);
    const rows = await this.select(
      before && after && or(lt(orders.occurredAt, before), and(eq(orders.occurredAt, before), lt(orders.id, after[1]))),
    ).limit(PAGE_SIZE + 1);
    const page = rows.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    return {
      orders: page.map((row) => this.item(row)),
      ...(rows.length > PAGE_SIZE && last
        ? { nextCursor: encodeCursor([toTimestamp(last.order.occurredAt), last.order.id]) }
        : {}),
    };
  }

  async get(id: string): Promise<OrderDetail> {
    const parsed = orderIdSchema.safeParse(id);
    const [row] = parsed.success ? await this.select(eq(orders.id, parsed.data)).limit(1) : [];
    if (!row) throw new ApiError(HttpStatus.NOT_FOUND, orderErrorCodes.orderMissing, 'No such order');
    const { order } = row;
    const [lines, paid, events] = await Promise.all([
      this.db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).orderBy(asc(orderItems.lineNo)),
      this.db
        .select()
        .from(payments)
        .where(eq(payments.orderId, order.id))
        .orderBy(asc(payments.occurredAt), asc(payments.id)),
      this.db
        .select({ event: orderStatusEvents, byName: users.name })
        .from(orderStatusEvents)
        .leftJoin(users, eq(users.id, orderStatusEvents.userId))
        .where(eq(orderStatusEvents.orderId, order.id))
        .orderBy(asc(orderStatusEvents.occurredAt), asc(orderStatusEvents.id)),
    ]);
    const live = lines.filter((line) => line.voidedAt === null).map((line) => line.id);
    const taxes =
      live.length === 0
        ? []
        : await this.db
            .select()
            .from(orderItemTaxes)
            .where(and(inArray(orderItemTaxes.orderItemId, live), isNull(orderItemTaxes.removedAt)));
    return {
      ...this.item(row),
      subtotal: order.subtotal,
      discountTotal: order.discountTotal,
      taxTotal: order.taxTotal,
      note: order.note,
      tillName: row.tillName,
      lines: lines.map((line) => ({
        id: line.id,
        name: line.variantName === null ? line.productName : `${line.productName}, ${line.variantName}`,
        sku: line.sku,
        unit: line.unit,
        unitPrice: line.unitPrice,
        quantityMilli: line.quantityMilli,
        total: line.lineTotal,
        voided: line.voidedAt !== null,
      })),
      taxes: sumTaxes(taxes),
      payments: paid.map((payment) => ({
        id: payment.id,
        method: payment.method,
        status: payment.status,
        amount: payment.amount,
        tendered: payment.tendered,
        changeGiven: payment.changeGiven,
        occurredAt: toTimestamp(payment.occurredAt),
      })),
      history: events.map(({ event, byName }) => ({
        id: event.id,
        statusName: this.state(order, event.toStatus)?.name ?? event.toStatus,
        byName,
        occurredAt: toTimestamp(event.occurredAt),
      })),
    };
  }

  private select(where: SQL | undefined) {
    return this.db
      .select({
        order: orders,
        tillCode: tills.code,
        tillName: tills.name,
        branchName: branches.name,
        branchTimezone: branches.timezone,
        businessTimezone: business.timezone,
        cashierName: users.name,
      })
      .from(orders)
      .innerJoin(tills, eq(tills.id, orders.tillId))
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .innerJoin(users, eq(users.id, orders.userId))
      .innerJoin(business, eq(business.singleton, true))
      .where(where)
      .orderBy(desc(orders.occurredAt), desc(orders.id));
  }

  private item(row: Awaited<ReturnType<OrderReader['select']>>[number]): OrderListItem {
    const { order } = row;
    const state = this.state(order, order.status);
    return {
      id: order.id,
      number: orderNumber(row.tillCode, order.orderSeq),
      invoiceNo: order.invoiceNo,
      kind: order.kind,
      status: order.status,
      statusName: state?.name ?? order.status,
      phase: state?.phase ?? null,
      occurredAt: toTimestamp(order.occurredAt),
      timezone: row.branchTimezone ?? row.businessTimezone,
      branchName: row.branchName,
      cashierName: row.cashierName,
      total: order.total,
      paidTotal: order.paidTotal,
    };
  }

  /** The status in the flow its module declares. Every known module counts, also one that is off now. */
  private state(order: { kind: string; module: string }, status: string): OrderFlow['states'][number] | undefined {
    const flow =
      order.kind === 'return'
        ? returnFlow
        : this.boot.registry.find(({ definition }) => definition.key === order.module)?.definition.workflows?.order;
    return flow?.states.find((state) => state.key === status);
  }
}

/** One row per tax: the same name, rate and way of counting, summed over the lines. */
function sumTaxes(rows: readonly { name: string; rateBp: number; inclusive: boolean; amount: number }[]) {
  const totals = new Map<string, OrderDetail['taxes'][number]>();
  for (const { name, rateBp, inclusive, amount } of rows) {
    const key = JSON.stringify([name, rateBp, inclusive]);
    const total = totals.get(key);
    if (total) total.amount += amount;
    else totals.set(key, { name, rateBp, inclusive, amount });
  }
  return [...totals.values()].sort((a, b) => a.name.localeCompare(b.name) || a.rateBp - b.rateBp);
}
