import {
  sellableItemSchema,
  tillStaffSchema,
  type CommandError,
  type CommitOrderArgs,
  type SellableItem,
  type TillModuleState,
  type TillStaff,
} from '@stackpos/core';
import { tillModules } from '../modules/registry.js';
import { TILL } from '../sync-status/status.fixture.js';

const id = (tail: number) => `019b5000-0000-7000-8000-${String(tail).padStart(12, '0')}`;

export function person(tail: number, name: string, roleKey = 'cashier'): TillStaff {
  return tillStaffSchema.parse({ userId: id(tail), name, roleKey, permissions: ['orders.process'] });
}

export function item(tail: number, change: Record<string, unknown> = {}): SellableItem {
  return sellableItemSchema.parse({
    variantId: id(tail),
    productId: id(tail),
    productName: `Product ${tail}`,
    unit: 'each',
    unitPrice: 10_000,
    taxes: [],
    ...change,
  });
}

const refusal = (code: string, details?: unknown): CommandError =>
  ({ code, message: `core says ${code}`, ...(details === undefined ? {} : { details }) }) as CommandError;

interface Payment {
  readonly id: string;
  readonly tendered: number;
  readonly changeGiven: number;
  readonly amount: number;
}

/** The module these tests sell with: the one a new shop can pick. */
export const SELLING_MODULE = Object.values(tillModules).find((entry) => entry.definition.availableForSetup)!.definition
  .key;

/**
 * A till core for tests of the screens: it checks PINs, keeps orders, and can lose its answers. Every PIN is
 * `482915`.
 */
export class FakeCore {
  staff: TillStaff[] = [person(20, 'Ada', 'owner'), person(21, 'Bola'), person(22, 'Chidi')];
  items: SellableItem[] = [
    item(1, { productName: 'Bottled water', sku: 'WATER-75' }),
    item(2, { productName: 'Soap' }),
  ];
  modules: TillModuleState = { primaryModule: SELLING_MODULE, branchId: TILL.branchId, rows: [] };
  loggedIn: TillStaff | null = null;
  tries = 5;
  lockedUntil: string | null = null;
  readonly orders = new Map<string, CommitOrderArgs>();
  /** Every `commit_order` that reached the core, saved or not. */
  readonly commits: CommitOrderArgs[] = [];
  /** `lose_answer` saves the order but answers with an error; `fail` saves nothing. */
  commit: 'works' | 'lose_answer' | 'fail' = 'works';
  /** While false, `get_order` fails without saying whether the order is there. */
  answersAboutOrders = true;
  private readonly listeners = new Map<string, Set<() => void>>();

  listen = (event: string, onEvent: () => void) => {
    const all = this.listeners.get(event) ?? new Set();
    this.listeners.set(event, all.add(onEvent));
    return Promise.resolve(() => void all.delete(onEvent));
  };

  emit(event: string) {
    for (const onEvent of this.listeners.get(event) ?? []) onEvent();
  }

  invoke = async (name: string, { args }: { args: Record<string, unknown> }): Promise<unknown> => {
    switch (name) {
      case 'module_state':
        return this.modules;
      case 'sellable_items':
        return { items: this.items };
      case 'list_staff':
        return { staff: this.staff };
      case 'current_staff':
        return this.loggedIn ? { staff: this.loggedIn } : {};
      case 'log_out':
        this.loggedIn = null;
        return {};
      case 'log_in':
        return this.logIn(args as { userId: string; pin: string });
      case 'commit_order':
        return this.save(args as unknown as CommitOrderArgs);
      case 'get_order':
        return this.order(args['orderId'] as string);
      default:
        throw refusal('internal_error');
    }
  };

  private logIn({ userId, pin }: { userId: string; pin: string }) {
    const found = this.staff.find((one) => one.userId === userId);
    if (!found) throw refusal('staff_unavailable');
    if (this.lockedUntil) throw refusal('pin_locked', { until: this.lockedUntil });
    if (pin !== '482915') throw refusal('pin_wrong', { triesLeft: --this.tries });
    this.loggedIn = found;
    return found;
  }

  private save(args: CommitOrderArgs) {
    if (!this.loggedIn) throw refusal('not_logged_in');
    this.commits.push(args);
    if (this.commit === 'fail') throw refusal('store_write_failed');
    if (this.orders.has(args.orderId)) throw refusal('invalid_event');
    this.orders.set(args.orderId, args);
    if (this.commit === 'lose_answer') throw refusal('store_failed');
    return {
      orderId: args.orderId,
      tillCode: TILL.code,
      orderSeq: this.orders.size,
      revision: 1,
      status: 'completed',
    };
  }

  private order(orderId: string) {
    if (!this.answersAboutOrders) throw refusal('store_failed');
    const saved = this.orders.get(orderId);
    if (!saved) throw refusal('order_missing');
    const rows = payloadOf<{ order: { order: { total: number; occurredAt: string } } }>(saved, 0).order;
    return {
      summary: {
        orderId,
        tillCode: TILL.code,
        orderSeq: this.orders.size,
        kind: 'sale',
        module: SELLING_MODULE,
        status: 'completed',
        total: rows.order.total,
        paidTotal: rows.order.total,
        revision: 1,
        occurredAt: rows.order.occurredAt,
        unsent: true,
      },
      rows,
      removed: { modifiers: [], taxes: [], discounts: [] },
      payments: [paymentOf(saved)],
    };
  }
}

/** The payment a sale's steps record. */
export function paymentOf(args: CommitOrderArgs): Payment {
  return payloadOf<{ payment: Payment }>(args, 1).payment;
}

function payloadOf<T>(args: CommitOrderArgs, index: number): T {
  const step = args.steps[index];
  if (!step) throw new Error(`the sale has no step ${index}`);
  return step.payload as T;
}
