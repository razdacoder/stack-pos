// @vitest-environment jsdom
// covers: spec 0009 AC-22 (the list that refreshes by itself, and one order in full).
import type { OrderDetail, OrderListItem } from '@stackpos/core';
import { act, cleanup, screen } from '@testing-library/react';
import type { ComponentPropsWithRef } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fillInJsdom, press, show } from '../shared/testing';
import type { LoadPage } from '../shared/use-paged-list';
import { OrderPage } from './OrderPage';
import { ORDERS_REFRESH_MS, OrdersPage } from './OrdersPage';

vi.mock('../shared/RouterLink', () => ({
  RouterLink: ({ children, ...rest }: ComponentPropsWithRef<'a'>) => <a {...rest}>{children}</a>,
}));

beforeAll(fillInJsdom);
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const sale = (id: number): OrderListItem => ({
  id: `order-${id}`,
  number: `T01-00000${id}`,
  invoiceNo: id,
  kind: 'sale',
  status: 'completed',
  statusName: 'Completed',
  phase: 'completed',
  // Late in the evening in London, already the next day in Lagos.
  occurredAt: '2026-12-27T23:30:00.000Z',
  timezone: 'Africa/Lagos',
  branchName: 'Yaba',
  cashierName: 'Bola',
  total: 150_000,
  paidTotal: 150_000,
});
const retry = vi.fn<() => Promise<void>>(async () => {});
const numbers = () => screen.queryAllByRole('link').map((link) => link.textContent);
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms).then(() => {}));

describe('the orders page', () => {
  it('AC-22: a synced sale shows by itself, without a reload', async () => {
    vi.useFakeTimers();
    const load = vi.fn<LoadPage<OrderListItem>>(async () => ({ items: [sale(1)] }));
    show(<OrdersPage first={{ items: [] }} load={load} retry={retry} />);
    expect(screen.getByText('No sales yet')).toBeTruthy();
    await pass(ORDERS_REFRESH_MS);
    expect(numbers()).toEqual(['T01-000001']);
  });

  it('AC-22: Load more adds older orders, and then the rows stay where they are', async () => {
    vi.useFakeTimers();
    const load = vi.fn<LoadPage<OrderListItem>>(async () => ({ items: [sale(1)] }));
    show(<OrdersPage first={{ items: [sale(2)], nextCursor: 'older' }} load={load} retry={retry} />);
    await press('Load more');
    expect(load).toHaveBeenLastCalledWith('older');
    expect(numbers()).toEqual(['T01-000002', 'T01-000001']);
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    await pass(3 * ORDERS_REFRESH_MS);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('one order', () => {
  const order: OrderDetail = {
    ...sale(1),
    subtotal: 150_000,
    discountTotal: 0,
    taxTotal: 10_465,
    note: null,
    tillName: 'Front counter',
    lines: [
      {
        id: 'line-1',
        name: 'Rice',
        sku: 'R1',
        unit: 'kg',
        unitPrice: 100_000,
        quantityMilli: 1_500,
        total: 150_000,
        voided: false,
      },
    ],
    taxes: [{ name: 'VAT', rateBp: 750, inclusive: true, amount: 10_465 }],
    payments: [
      {
        id: 'payment-1',
        method: 'cash',
        status: 'captured',
        amount: 150_000,
        tendered: 200_000,
        changeGiven: 50_000,
        occurredAt: '2026-12-27T23:30:00.000Z',
      },
    ],
    history: [{ id: 'event-1', statusName: 'Completed', byName: 'Bola', occurredAt: '2026-12-27T23:30:00.000Z' }],
  };

  it('AC-22: shows the lines, taxes, cash given, change and history, in the time of the branch', () => {
    show(<OrderPage answer={{ ok: true, data: order }} retry={retry} />);
    const page = document.body.textContent;
    expect(page).toContain('Order T01-000001');
    expect(page).toContain('Rice');
    expect(page).toContain('1.5');
    expect(page).toMatch(/VAT 7\.5%, in the price.*104\.65/);
    expect(page).toMatch(/Cash given.*2,000\.00.*Change.*500\.00/);
    expect(page).toContain('by Bola');
    expect(page).toMatch(/28 Dec|Dec 28/);
  });

  it('tells an order that is not there from a server that did not answer', async () => {
    const { unmount } = show(<OrderPage answer={{ ok: false, code: 'order_missing', message: '' }} retry={retry} />);
    expect(screen.getByRole('heading', { level: 1, name: 'No such order' })).toBeTruthy();
    unmount();
    show(<OrderPage answer={{ ok: false, code: 'unreachable', message: '' }} retry={retry} />);
    await press('Try again');
    expect(retry).toHaveBeenCalled();
  });
});
