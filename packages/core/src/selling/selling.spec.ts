// covers: spec 0009 AC-18, AC-19, AC-20, AC-21 (cart rules and the steps one cash sale saves).
import { describe, expect, it } from 'vitest';
import {
  commitOrderArgsSchema,
  orderRowsSchema,
  paymentRecordedPayloadSchema,
  sellableItemSchema,
  tillStaffSchema,
} from '../contracts/index.js';
import { defineModule } from '../modules/definition.js';
import { resolveModuleState } from '../modules/state.js';
import { returnFlow } from '../workflow/order-flow.js';
import { branchIdSchema } from '../values/ids.js';
import { money } from '../values/money.js';
import { z } from 'zod';
import { addToCart, EMPTY_CART, MAX_LINE_QUANTITY, removeLine, searchItems, setQuantity } from './cart.js';
import { cashSale, changeFor, newSaleIds, priceCart, SaleRefused, type SaleContext } from './cash-sale.js';

const id = (tail: number) => `019b5000-0000-7000-8000-${String(tail).padStart(12, '0')}`;
const item = sellableItemSchema.parse({
  variantId: id(1),
  productId: id(2),
  productName: 'Bottled water',
  sku: 'WATER-75',
  unit: 'each',
  unitPrice: 10_000,
  taxes: [{ taxRateId: id(3), name: 'VAT', rateBp: 750, inclusive: false }],
});
const soap = sellableItemSchema.parse({ ...item, variantId: id(4), productName: 'Soap', sku: undefined, taxes: [] });
const staff = tillStaffSchema.parse({
  userId: id(5),
  name: 'Ada',
  roleKey: 'cashier',
  permissions: ['orders.process'],
});

const shop = defineModule({
  key: 'shop',
  name: 'Shop',
  vocabulary: [],
  settings: z.object({}),
  permissions: [],
  guards: [],
  workflows: {
    order: returnFlow,
  },
});
const context: SaleContext = {
  modules: [shop],
  module: 'shop',
  branchId: branchIdSchema.parse(id(6)),
  state: resolveModuleState({
    knownKeys: ['shop'],
    primaryModule: 'shop',
    rows: [],
    gate: () => true,
    definitions: [shop],
  }),
};

describe('the cart', () => {
  it('counts up a product added again, and keeps other products apart', () => {
    const cart = addToCart(addToCart(addToCart(EMPTY_CART, item), soap), item);
    expect(cart.lines.map((line) => [line.item.productName, line.quantity])).toEqual([
      ['Bottled water', 2],
      ['Soap', 1],
    ]);
  });

  it('puts a product on a new line once its price or tax changed, and leaves the old line alone', () => {
    const dearer = { ...item, unitPrice: 12_000 as typeof item.unitPrice };
    const untaxed = { ...item, taxes: [] };
    const cart = [item, dearer, untaxed, dearer].reduce(addToCart, EMPTY_CART);
    expect(cart.lines.map((line) => [line.item.unitPrice, line.quantity])).toEqual([
      [10_000, 1],
      [12_000, 2],
      [10_000, 1],
    ]);
    expect(new Set(cart.lines.map((line) => line.key)).size).toBe(3);
  });

  it('keeps a quantity whole and between 1 and the most a line may hold', () => {
    const cart = addToCart(EMPTY_CART, item);
    const quantity = (value: number) => setQuantity(cart, '1', value).lines[0]?.quantity;
    expect([0, -4, 2.9, NaN, 1_000_000].map(quantity)).toEqual([1, 1, 2, 1, MAX_LINE_QUANTITY]);
    expect(removeLine(cart, '1').lines).toEqual([]);
  });

  it('finds products by any part of the name or SKU, in any case', () => {
    const found = (text: string) => searchItems([item, soap], text).map((each) => each.productName);
    expect([found('WATER'), found('r-75'), found(' soa '), found(''), found('nothing')]).toEqual([
      ['Bottled water'],
      ['Bottled water'],
      ['Soap'],
      ['Bottled water', 'Soap'],
      [],
    ]);
  });
});

describe('a cash sale', () => {
  const cart = setQuantity(addToCart(EMPTY_CART, item), '1', 2);
  const sale = (tendered: number, over: object = {}) =>
    cashSale({ context, staff, cart, ids: newSaleIds(), tendered: money(tendered), ...over });

  it('prices each line, the tax and the total', () => {
    const priced = priceCart(context, cart);
    expect([priced.subtotal, priced.taxTotal, priced.total]).toEqual([20_000, 1_500, 21_500]);
    expect(priced.lineTotals.get('1')).toBe(21_500);
    expect(priceCart(context, EMPTY_CART).total).toBe(0);
  });

  it('says why a cart too large to price is refused, instead of throwing', () => {
    const huge = { ...item, unitPrice: Number.MAX_SAFE_INTEGER as typeof item.unitPrice };
    const priced = priceCart(context, setQuantity(addToCart(EMPTY_CART, huge), '1', 9));
    expect(priced).toMatchObject({ total: 0, refusal: expect.any(String) });
  });

  it('works out change, and refuses cash that does not cover the total', () => {
    expect(changeFor(money(21_500), money(25_000))).toBe(3_500);
    expect(changeFor(money(21_500), money(21_500))).toBe(0);
    expect(changeFor(money(21_500), money(21_499))).toBeUndefined();
    expect(changeFor(money(0), money(0))).toBeUndefined();
  });

  it('saves the order, the cash with its change, and the completion', () => {
    const args = commitOrderArgsSchema.parse(sale(25_000));
    expect(args.steps.map((step) => [step.type, step.phase])).toEqual([
      ['order.saved', 'open'],
      ['payment.recorded', undefined],
      ['order.moved', 'completed'],
    ]);
    const saved = args.steps[0]?.payload as { order: unknown };
    expect(orderRowsSchema.parse(saved.order).order).toMatchObject({ id: args.orderId, total: 21_500 });
    expect(paymentRecordedPayloadSchema.parse(args.steps[1]?.payload).payment).toMatchObject({
      amount: 21_500,
      tendered: 25_000,
      changeGiven: 3_500,
      userId: staff.userId,
    });
  });

  it('keeps the order and the payment the same when it is tried again', () => {
    const ids = newSaleIds();
    const paymentOf = (args: ReturnType<typeof sale>) =>
      paymentRecordedPayloadSchema.parse(args.steps[1]?.payload).payment.id;
    const [first, again] = [sale(25_000, { ids }), sale(30_000, { ids })];
    expect(again.orderId).toBe(first.orderId);
    expect(paymentOf(again)).toBe(paymentOf(first));
  });

  it('refuses too little cash, an empty cart, a zero total and someone who may not sell', () => {
    const free = addToCart(EMPTY_CART, { ...soap, unitPrice: 0 as typeof soap.unitPrice });
    expect(() => sale(21_499)).toThrow(SaleRefused);
    expect(() => sale(100, { cart: EMPTY_CART })).toThrow(SaleRefused);
    expect(() => sale(0, { cart: free })).toThrow(SaleRefused);
    expect(() => sale(25_000, { staff: { ...staff, permissions: [] } })).toThrow(SaleRefused);
  });
});
