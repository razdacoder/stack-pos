// covers: spec 0008 AC-6, AC-10 (the steps the test sale commits are the ones the contracts and flows allow).
import {
  commitOrderArgsSchema,
  orderMovedPayloadSchema,
  orderRowsSchema,
  orderTransitionSchema,
  paymentRecordedPayloadSchema,
  resolveModuleState,
  sellableItemSchema,
  tillStaffSchema,
} from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { TILL } from '../sync-status/status.fixture.js';
import { tillModules } from '../modules/registry.js';
import { cashSale, priceCart, TestSaleRefused } from './test-sale.js';

const modules = Object.values(tillModules).map((entry) => entry.definition);
const id = (tail: number) => `019b5000-0000-7000-8000-${String(tail).padStart(12, '0')}`;
const item = sellableItemSchema.parse({
  variantId: id(11),
  productId: id(12),
  productName: 'Water',
  unit: 'each',
  unitPrice: 10_000,
  taxes: [{ taxRateId: id(13), name: 'VAT', rateBp: 750, inclusive: false }],
});
const staff = tillStaffSchema.parse({
  userId: id(14),
  name: 'Ada',
  roleKey: 'cashier',
  permissions: ['orders.process'],
});

function sale(module: string, enabled = true) {
  const state = resolveModuleState({
    knownKeys: modules.map((definition) => definition.key),
    primaryModule: module,
    rows: [{ module, branchId: null, enabled, settings: {} }],
    gate: () => true,
    definitions: modules,
  });
  return { modules, state, module, branchId: TILL.branchId, staff, cart: [{ item, quantity: 2 }] };
}

describe.each(modules.map((definition) => definition.key))('a cash sale in %s', (module) => {
  it('commits an order, its payment, and the move its flow makes by itself', () => {
    const args = commitOrderArgsSchema.parse(cashSale(sale(module)));
    const [saved, paid] = args.steps;
    const payload = saved?.payload as { order: unknown; transition: unknown };
    expect(orderRowsSchema.parse(payload.order).order).toMatchObject({ id: args.orderId, total: 21_500 });
    expect(orderTransitionSchema.parse(payload.transition).from).toBeUndefined();
    expect(paymentRecordedPayloadSchema.parse(paid?.payload).payment.amount).toBe(21_500);
    for (const moved of args.steps.slice(2)) {
      expect(moved.phase).toBe('completed');
      expect(orderMovedPayloadSchema.parse(moved.payload).transition.automatic).toBe(true);
    }
  });
});

it('gives every row of every sale an ID of its own, made from the time', () => {
  const idsIn = (value: unknown, key = ''): string[] => {
    if (typeof value === 'string') return key === 'id' ? [value] : [];
    if (typeof value !== 'object' || value === null) return [];
    return Object.entries(value).flatMap(([name, inner]) => idsIn(inner, name));
  };
  const module = modules[0]!.key;
  const ids = [cashSale(sale(module)), cashSale(sale(module))].flatMap((args) => idsIn(args.steps));
  // Per sale: the order, its line, that line's tax, the payment, and at least the first status.
  expect(ids.length).toBeGreaterThanOrEqual(10);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.filter((made) => !z.uuidv7().safeParse(made).success)).toEqual([]);
});

it('prices the cart with its taxes', () => {
  expect(priceCart(sale(modules[0]!.key)).total).toBe(21_500);
});

it('refuses someone who may not sell', () => {
  const module = modules[0]!.key;
  expect(() => cashSale({ ...sale(module), staff: { ...staff, permissions: [] } })).toThrow(TestSaleRefused);
});
