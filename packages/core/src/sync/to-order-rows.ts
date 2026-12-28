import { orderRowsSchema, type OrderRows } from '../contracts/sync/order-rows.js';
import type { PricedOrder } from '../pricing/schemas.js';
import { ValueError } from '../values/errors.js';
import {
  newId,
  orderDiscountIdSchema,
  orderItemModifierIdSchema,
  orderItemTaxIdSchema,
  type BranchId,
  type CategoryId,
  type CustomerId,
  type OrderId,
  type OrderItemId,
  type ProductId,
  type ShiftId,
  type UserId,
  type VariantId,
} from '../values/ids.js';
import type { Timestamp } from '../values/timestamp.js';

/** What a line says besides its price: the catalog snapshot, the note, and who removed it. */
export interface OrderLineDetails {
  readonly productName: string;
  readonly variantName?: string | undefined;
  readonly sku?: string | undefined;
  readonly variantId?: VariantId | undefined;
  readonly productId?: ProductId | undefined;
  readonly categoryId?: CategoryId | undefined;
  readonly note?: string | undefined;
  /** Needed on a voided line, unless `previous` already has it. */
  readonly voidedAt?: Timestamp | undefined;
  readonly voidedByUserId?: UserId | undefined;
}

/** What an order says besides its prices. */
export interface OrderDetails {
  readonly orderId: OrderId;
  readonly module: string;
  readonly branchId: BranchId;
  readonly userId: UserId;
  readonly shiftId?: ShiftId | undefined;
  readonly customerId?: CustomerId | undefined;
  readonly originalOrderId?: OrderId | undefined;
  readonly note?: string | undefined;
  readonly occurredAt: Timestamp;
  /** By `itemId`. A charge line needs none: its name is the charge's. */
  readonly lines: ReadonlyMap<OrderItemId, OrderLineDetails>;
}

/** The rows an order already has, rows marked removed included, so an edit reuses their IDs. */
export type PreviousOrderRows = Pick<OrderRows, 'items' | 'modifiers' | 'taxes' | 'discounts'>;

/** Hands out the IDs of earlier rows with the same key, oldest first, then new ones. */
function idSource<Row extends { readonly id: Id }, Id extends string>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
  fresh: () => Id,
): (key: string) => Id {
  const known = new Map<string, Id[]>();
  for (const row of rows) {
    const key = keyOf(row);
    known.set(key, [...(known.get(key) ?? []), row.id]);
  }
  return (key) => known.get(key)?.shift() ?? fresh();
}

const keyOf = (...parts: readonly (string | undefined)[]) => JSON.stringify(parts.map((part) => part ?? null));

/**
 * Turns a priced order into the rows a till stores and sends (spec 0008, *Events*). `toPricedOrder` is its exact
 * inverse. Pass the order's `previous` rows when editing: a line, modifier, tax or discount that is still there keeps
 * its ID. Throws a ValueError when a line has no name, or is voided with no time.
 */
export function toOrderRows(priced: PricedOrder, details: OrderDetails, previous?: PreviousOrderRows): OrderRows {
  const modifierId = idSource(
    previous?.modifiers ?? [],
    (row) => keyOf(row.orderItemId, row.modifierId),
    () => newId(orderItemModifierIdSchema),
  );
  const taxId = idSource(
    previous?.taxes ?? [],
    (row) => keyOf(row.orderItemId, row.taxRateId),
    () => newId(orderItemTaxIdSchema),
  );
  const discountId = idSource(
    previous?.discounts ?? [],
    (row) => keyOf(row.orderItemId, row.discountId, row.kind, row.name),
    () => newId(orderDiscountIdSchema),
  );
  const earlierItems = new Map((previous?.items ?? []).map((item) => [item.id, item]));
  const itemIdOf = new Map(priced.lines.map((line) => [line.lineNo, line.itemId]));

  const items = priced.lines.map((line) => {
    const own = details.lines.get(line.itemId);
    const earlier = earlierItems.get(line.itemId);
    const productName = line.chargeName ?? own?.productName ?? earlier?.productName;
    if (productName === undefined) {
      throw new ValueError('order_rows_invalid', `line ${line.lineNo} has no product name`);
    }
    const voidedAt = line.voided ? (own?.voidedAt ?? earlier?.voidedAt) : undefined;
    if (line.voided && voidedAt === undefined) {
      throw new ValueError('order_rows_invalid', `line ${line.lineNo} is voided but has no time`);
    }
    const snapshot = own ?? earlier;
    return {
      id: line.itemId,
      lineNo: line.lineNo,
      variantId: snapshot?.variantId,
      productId: snapshot?.productId,
      categoryId: snapshot?.categoryId,
      originalItemId: line.originalItemId,
      productName,
      variantName: snapshot?.variantName,
      sku: snapshot?.sku,
      unit: line.unit,
      unitPrice: line.unitPrice,
      quantityMilli: line.quantityMilli,
      lineSubtotal: line.lineSubtotal,
      lineDiscount: line.lineDiscount,
      lineTax: line.lineTax,
      lineTotal: line.lineTotal,
      chargeKey: line.chargeKey,
      note: snapshot?.note,
      voidedAt,
      voidedByUserId: line.voided ? (own?.voidedByUserId ?? earlier?.voidedByUserId) : undefined,
    };
  });

  const rows = {
    order: {
      id: details.orderId,
      kind: priced.kind,
      module: details.module,
      branchId: details.branchId,
      shiftId: details.shiftId,
      userId: details.userId,
      customerId: details.customerId,
      originalOrderId: details.originalOrderId,
      subtotal: priced.subtotal,
      discountTotal: priced.discountTotal,
      taxTotal: priced.taxTotal,
      total: priced.total,
      pricingVersion: priced.pricingVersion,
      note: details.note,
      occurredAt: details.occurredAt,
    },
    items,
    modifiers: priced.lines.flatMap((line) =>
      line.modifiers.map((modifier) => ({
        id: modifierId(keyOf(line.itemId, modifier.modifierId)),
        orderItemId: line.itemId,
        ...modifier,
      })),
    ),
    taxes: priced.lines.flatMap((line) =>
      line.taxes.map((tax) => ({
        id: taxId(keyOf(line.itemId, tax.taxRateId)),
        orderItemId: line.itemId,
        ...tax,
      })),
    ),
    discounts: priced.discounts.map(({ scope, lineNo, ...discount }) => {
      const orderItemId = scope === 'line' && lineNo !== undefined ? itemIdOf.get(lineNo) : undefined;
      if (scope === 'line' && orderItemId === undefined) {
        throw new ValueError('order_rows_invalid', `a discount points at line ${lineNo ?? '?'}, which is not there`);
      }
      return {
        id: discountId(keyOf(orderItemId, discount.discountId, discount.kind, discount.name)),
        orderItemId,
        ...discount,
      };
    }),
  };
  // JSON drops the undefined fields, so the event, the mirror and a test see one shape.
  return orderRowsSchema.parse(JSON.parse(JSON.stringify(rows)));
}
