import { ValueError } from '../values/errors.js';
import { pricedOrderSchema, type PricedOrder } from './schemas.js';

/** An `orders` row's pricing columns. */
export interface OrderRow {
  kind: string;
  pricingVersion: number;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  total: number;
}

/** An `order_items` row's pricing columns. */
export interface OrderItemRow {
  id: string;
  lineNo: number;
  unitPrice: number;
  quantityMilli: number;
  unit: string;
  lineSubtotal: number;
  lineDiscount: number;
  lineTax: number;
  lineTotal: number;
  chargeKey: string | null;
  productName: string;
  originalItemId: string | null;
  voidedAt: unknown;
}

/** An `order_item_modifiers` row. */
export interface OrderItemModifierRow {
  orderItemId: string;
  modifierId: string;
  groupName: string;
  name: string;
  unitPrice: number;
  quantityMilli: number;
  amount: number;
}

/** An `order_item_taxes` row. */
export interface OrderItemTaxRow {
  orderItemId: string;
  taxRateId: string;
  name: string;
  rateBp: number;
  inclusive: boolean;
  amount: number;
}

/** An `order_discounts` row. */
export interface OrderDiscountRow {
  orderItemId: string | null;
  discountId: string | null;
  name: string;
  kind: string;
  value: number;
  amount: number;
  position: number;
  approvedByUserId: string | null;
}

/** One stored order with its child rows, as plain objects (core never imports `@stackpos/db`). */
export interface StoredOrderRows {
  order: OrderRow;
  items: readonly OrderItemRow[];
  /** In insertion order (UUIDv7 `id` order). */
  modifiers: readonly OrderItemModifierRow[];
  taxes: readonly OrderItemTaxRow[];
  discounts: readonly OrderDiscountRow[];
}

const present = <T>(value: T | null): T | undefined => (value === null ? undefined : value);

/**
 * Maps stored order rows into a `PricedOrder` for the server recheck (spec 0006, *Rows to PricedOrder*). Throws
 * a ValueError when a row is malformed (an unknown kind, a discount pointing at a missing line).
 */
export function toPricedOrder(rows: StoredOrderRows): PricedOrder {
  const lineNoOf = new Map(rows.items.map((item) => [item.id, item.lineNo]));
  const raw = {
    pricingVersion: rows.order.pricingVersion,
    kind: rows.order.kind,
    lines: rows.items.map((item) => ({
      itemId: item.id,
      lineNo: item.lineNo,
      unitPrice: item.unitPrice,
      quantityMilli: item.quantityMilli,
      unit: item.unit,
      lineSubtotal: item.lineSubtotal,
      lineDiscount: item.lineDiscount,
      lineTax: item.lineTax,
      lineTotal: item.lineTotal,
      chargeKey: present(item.chargeKey),
      chargeName: item.chargeKey === null ? undefined : item.productName,
      originalItemId: present(item.originalItemId),
      voided: item.voidedAt !== null && item.voidedAt !== undefined,
      modifiers: rows.modifiers.filter((m) => m.orderItemId === item.id).map(({ orderItemId: _o, ...m }) => m),
      taxes: rows.taxes.filter((t) => t.orderItemId === item.id).map(({ orderItemId: _o, ...t }) => t),
    })),
    discounts: rows.discounts.map((d) => {
      const lineNo = d.orderItemId === null ? undefined : lineNoOf.get(d.orderItemId);
      if (d.orderItemId !== null && lineNo === undefined) {
        throw new ValueError('pricing_rows_invalid', `discount points at a line not on the order: ${d.orderItemId}`);
      }
      return {
        scope: d.orderItemId === null ? 'order' : 'line',
        position: d.position,
        lineNo,
        discountId: present(d.discountId),
        name: d.name,
        kind: d.kind,
        value: d.value,
        amount: d.amount,
        approvedByUserId: present(d.approvedByUserId),
      };
    }),
    subtotal: rows.order.subtotal,
    discountTotal: rows.order.discountTotal,
    taxTotal: rows.order.taxTotal,
    total: rows.order.total,
  };
  const parsed = pricedOrderSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ValueError(
      'pricing_rows_invalid',
      `stored order rows do not form a priced order: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}
