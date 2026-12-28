import type { CommitOrderArgs, TillStaff } from '../contracts/tauri/orders.js';
import type { ModuleDefinition } from '../modules/definition.js';
import type { ModuleState } from '../modules/state.js';
import { buildPricingContext } from '../pricing/context.js';
import { priceOrder } from '../pricing/price-order.js';
import type { ItemLineInput, PricedOrder } from '../pricing/schemas.js';
import { toOrderRows, type OrderDetails } from '../sync/to-order-rows.js';
import {
  newId,
  orderIdSchema,
  orderItemIdSchema,
  orderStatusEventIdSchema,
  paymentIdSchema,
  type BranchId,
  type OrderId,
  type PaymentId,
} from '../values/ids.js';
import { money, type Money } from '../values/money.js';
import { nowTimestamp } from '../values/timestamp.js';
import { buildWorkflowContext } from '../workflow/context.js';
import { automaticMove, decideOrderCreate, type DecidedMove, type MoveDecision } from '../workflow/decide.js';
import { findState } from '../workflow/flow.js';
import type { Cart, CartLine } from './cart.js';

/** Where a sale happens: the branch, and the module whose rules price it and move it. */
export interface SaleContext {
  readonly modules: readonly ModuleDefinition[];
  readonly state: ModuleState;
  readonly module: string;
  readonly branchId: BranchId;
}

/** Identifies one sale. Made once and kept with the cart, so trying again can never save a second sale. */
export interface SaleIds {
  readonly orderId: OrderId;
  readonly paymentId: PaymentId;
}

export function newSaleIds(): SaleIds {
  return { orderId: newId(orderIdSchema), paymentId: newId(paymentIdSchema) };
}

/** A cash sale ready to be saved. */
export interface CashSale {
  readonly context: SaleContext;
  readonly staff: TillStaff;
  readonly cart: Cart;
  readonly ids: SaleIds;
  /** The cash the customer handed over. */
  readonly tendered: Money;
}

/** What a cart costs, for the screen. */
export interface PricedCart {
  /** Each cart line's total, by its key. */
  readonly lineTotals: ReadonlyMap<string, Money>;
  readonly subtotal: Money;
  readonly discountTotal: Money;
  readonly taxTotal: Money;
  readonly total: Money;
  /** Why this cart can't be priced, in words to show. The amounts are then zero. */
  readonly refusal?: string;
}

/** A sale the rules refuse, with what to show. */
export class SaleRefused extends Error {
  override readonly name = 'SaleRefused';
}

type PricedLineInput = { readonly line: CartLine; readonly input: ItemLineInput };

function inputsOf(cart: Cart): PricedLineInput[] {
  return cart.lines.map((line, index) => ({
    line,
    input: {
      type: 'item',
      itemId: newId(orderItemIdSchema),
      lineNo: index + 1,
      strategy: 'unit',
      strategyInput: {
        unitPrice: line.item.unitPrice,
        quantityMilli: line.quantity * 1000,
        unit: line.item.unit,
      },
      taxes: line.item.taxes,
    },
  }));
}

function price(context: SaleContext, inputs: readonly PricedLineInput[]): PricedOrder {
  const pricing = buildPricingContext({
    modules: context.modules,
    state: context.state,
    branchId: context.branchId,
    taxRates: [],
  });
  const lines = inputs.map(({ input }) => input);
  const result = priceOrder({ kind: 'sale', module: context.module, lines }, pricing);
  if (!result.ok) throw new SaleRefused(result.issues.map((issue) => issue.message).join(' '));
  return result.order;
}

const ZERO = money(0);

/** The cart's lines, tax and total. Never throws for a cart the rules refuse: `refusal` says why. */
export function priceCart(context: SaleContext, cart: Cart): PricedCart {
  const nothing = { lineTotals: new Map(), subtotal: ZERO, discountTotal: ZERO, taxTotal: ZERO, total: ZERO };
  if (cart.lines.length === 0) return nothing;
  const inputs = inputsOf(cart);
  try {
    const order = price(context, inputs);
    const totals = new Map(order.lines.map((line) => [line.itemId, line.lineTotal]));
    return {
      lineTotals: new Map(inputs.map(({ line, input }) => [line.key, totals.get(input.itemId) ?? ZERO])),
      subtotal: order.subtotal,
      discountTotal: order.discountTotal,
      taxTotal: order.taxTotal,
      total: order.total,
    };
  } catch (error) {
    if (error instanceof SaleRefused) return { ...nothing, refusal: error.message };
    throw error;
  }
}

/** The change for this much cash, or `undefined` when it does not cover the total or there is nothing to pay. */
export function changeFor(total: Money, tendered: Money): Money | undefined {
  return total > 0 && tendered >= total ? money(tendered - total) : undefined;
}

function allowed(decision: MoveDecision): Extract<MoveDecision, { ok: true }> {
  if (decision.ok) return decision;
  throw new SaleRefused(decision.blocks.map((block) => block.message).join(' '));
}

function lineDetails(inputs: readonly PricedLineInput[]): OrderDetails['lines'] {
  return new Map(inputs.map(({ line, input }) => [input.itemId, line.item]));
}

/**
 * One cash sale paid in full, as the steps `commit_order` saves together: the order, the payment, and the move the
 * order makes by itself once it is paid (when its flow has one). Throws `SaleRefused` when a rule stops it.
 */
export function cashSale({ context, staff, cart, ids, tendered }: CashSale): CommitOrderArgs {
  const { branchId, module } = context;
  const { orderId } = ids;
  if (cart.lines.length === 0) throw new SaleRefused('There is nothing in the cart.');
  const inputs = inputsOf(cart);
  const priced = price(context, inputs);
  if (priced.total <= 0) throw new SaleRefused('A sale with a total of zero can’t be paid.');
  const changeGiven = changeFor(priced.total, tendered);
  if (changeGiven === undefined) throw new SaleRefused('The cash given is less than the total.');

  const workflow = buildWorkflowContext({ modules: context.modules, state: context.state, branchId });
  const flow = workflow.flowFor({ module, kind: 'sale' });
  if (!flow) throw new SaleRefused('This version has no order flow for this module.');
  const actor = { userId: staff.userId, permissions: new Set(staff.permissions) };
  const created = allowed(
    decideOrderCreate(workflow, { order: { branchId, module, kind: 'sale' }, to: flow.initial, actor }),
  );
  const occurredAt = nowTimestamp();
  const transition = (move: DecidedMove, automatic: boolean) => ({
    id: newId(orderStatusEventIdSchema),
    orderId,
    ...(move.from === undefined ? {} : { from: move.from }),
    to: move.to,
    occurredAt,
    userId: staff.userId,
    overrides: move.overrides,
    automatic,
  });
  const details: OrderDetails = {
    orderId,
    module,
    branchId,
    userId: staff.userId,
    occurredAt,
    lines: lineDetails(inputs),
  };
  const steps: CommitOrderArgs['steps'] = [
    {
      type: 'order.saved',
      payload: { order: toOrderRows(priced, details), transition: transition(created.move, false) },
      phase: findState(flow, created.move.to)?.phase ?? 'open',
    },
    {
      type: 'payment.recorded',
      payload: {
        payment: {
          id: ids.paymentId,
          orderId,
          method: 'cash',
          amount: priced.total,
          tendered,
          changeGiven,
          status: 'succeeded',
          userId: staff.userId,
          occurredAt,
        },
      },
    },
  ];
  const paid = automaticMove(
    workflow,
    {
      orderId,
      branchId,
      module,
      kind: 'sale',
      status: created.move.to,
      total: priced.total,
      paidTotal: priced.total,
      hasPendingPayment: false,
      activeLineCount: inputs.length,
    },
    actor,
  );
  if (paid) {
    const { move } = allowed(paid);
    steps.push({ type: 'order.moved', payload: { transition: transition(move, true) }, phase: move.phase });
  }
  return { orderId, steps };
}
