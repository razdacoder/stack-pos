// Spec 0008: order rows, order numbers and pairing codes.
import { describe, expect, it } from 'vitest';
import { toPricedOrder } from '../pricing/from-rows.js';
import { priceOrder } from '../pricing/price-order.js';
import {
  context,
  testModule,
  fixed,
  item,
  itemId,
  percent,
  sale,
  uuid,
  VAT_ADDED,
  CONSUMPTION_ADDED,
} from '../pricing/pricing.spec-helpers.js';
import type { PricedOrder, PricingInput } from '../pricing/schemas.js';
import { ValueError } from '../values/errors.js';
import { branchIdSchema, modifierIdSchema, orderIdSchema, userIdSchema } from '../values/ids.js';
import { timestampSchema } from '../values/timestamp.js';
import { formatPairingCode, normalizePairingCode, orderNumber, PAIRING_CODE_ALPHABET } from './index.js';
import { toOrderRows, type OrderDetails } from './to-order-rows.js';

const T = timestampSchema.parse('2026-12-24T10:15:30.123Z');
const ginger = { modifierId: modifierIdSchema.parse(uuid(31)), groupName: 'Extras', name: 'Ginger', unitPrice: 10000 };

const details = (extra: Partial<OrderDetails> = {}): OrderDetails => ({
  orderId: orderIdSchema.parse(uuid(1)),
  module: 'test',
  branchId: branchIdSchema.parse(uuid(2)),
  userId: userIdSchema.parse(uuid(3)),
  occurredAt: T,
  lines: new Map([
    [itemId(1), { productName: 'Zobo', sku: 'ZB' }],
    [itemId(2), { productName: 'Puff puff', voidedAt: T }],
  ]),
  ...extra,
});

function priced(input: PricingInput): PricedOrder {
  const result = priceOrder(input, context([testModule]));
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.order;
}

const full = () =>
  sale(
    [
      item(1, 150000, 2000, {
        modifiers: [ginger, ginger],
        taxes: [VAT_ADDED, CONSUMPTION_ADDED],
        discounts: [fixed(500)],
      }),
      item(2, 20000, 1000, { taxes: [VAT_ADDED], voided: true }),
    ],
    { orderDiscounts: [percent(1000), fixed(100)] },
  );

describe('toOrderRows', () => {
  it('is undone exactly by toPricedOrder', () => {
    const order = priced(full());
    const rows = toOrderRows(order, details());
    expect(toPricedOrder(rows)).toEqual(order);
    expect(rows.items.map((row) => row.productName)).toContain('Zobo');
    expect(new Set([...rows.modifiers, ...rows.taxes, ...rows.discounts].map((row) => row.id)).size).toBe(9);
  });

  it('names a charge line after its charge', () => {
    const order = priced(sale([item(1, 1000, 1000)], { module: 'test' }));
    const rows = toOrderRows(order, details());
    const charge = rows.items.find((row) => row.chargeKey !== undefined);
    expect(charge?.productName).toBe(order.lines.find((line) => line.chargeKey)?.chargeName);
    expect(toPricedOrder(rows)).toEqual(order);
  });

  it('reuses the IDs of what is still there, removed rows included', () => {
    const first = toOrderRows(priced(full()), details());
    const edited = toOrderRows(
      priced(sale([item(1, 150000, 3000, { modifiers: [ginger], taxes: [VAT_ADDED] })])),
      details(),
      first,
    );
    expect(edited.modifiers.map((row) => row.id)).toEqual([first.modifiers[0]?.id]);
    const vat = first.taxes.find((row) => row.orderItemId === itemId(1) && row.taxRateId === VAT_ADDED.taxRateId);
    expect(edited.taxes.filter((row) => row.orderItemId === itemId(1)).map((row) => row.id)).toEqual([vat?.id]);
    // The removed rows are still in `previous`, so bringing everything back brings back the same IDs.
    const back = toOrderRows(priced(full()), details(), first);
    expect(back).toEqual(first);
  });

  it('refuses a line with no name, and a voided line with no time', () => {
    expect(() => toOrderRows(priced(full()), details({ lines: new Map() }))).toThrow(ValueError);
    const lines = new Map([
      [itemId(1), { productName: 'Zobo' }],
      [itemId(2), { productName: 'Puff puff' }],
    ]);
    expect(() => toOrderRows(priced(full()), details({ lines }))).toThrow(/voided/);
  });

  it('is read back without the rows an edit removed', () => {
    const order = priced(sale([item(1, 1000, 1000, { taxes: [VAT_ADDED] })]));
    const rows = toOrderRows(order, details());
    const removed = { ...toOrderRows(priced(full()), details()).modifiers[0]!, removedAt: new Date() };
    expect(toPricedOrder({ ...rows, modifiers: [removed] })).toEqual(order);
  });
});

describe('orderNumber', () => {
  it('pads to six digits and grows past them', () => {
    expect(orderNumber('T03', 127)).toBe('T03-000127');
    expect(orderNumber('T03R', 1_234_567)).toBe('T03R-1234567');
  });
});

describe('pairing codes', () => {
  it('reads what people type', () => {
    for (const typed of ['K7QP-3WMX', 'k7qp3wmx', ' k7qp – 3wmx '])
      expect(normalizePairingCode(typed)).toBe('K7QP3WMX');
    expect(formatPairingCode('K7QP3WMX')).toBe('K7QP-3WMX');
  });

  it('refuses the wrong length and letters that are never used', () => {
    for (const typed of ['', 'K7QP3WM', 'K7QP3WMXX', 'K7QP3WM0', 'K7QP3WMO']) {
      expect(normalizePairingCode(typed)).toBeUndefined();
    }
    expect(PAIRING_CODE_ALPHABET).toHaveLength(30);
  });
});
