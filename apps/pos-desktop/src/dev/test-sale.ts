import {
  automaticMove,
  buildPricingContext,
  buildWorkflowContext,
  decideOrderCreate,
  findState,
  newId,
  nowTimestamp,
  orderIdSchema,
  orderItemIdSchema,
  orderStatusEventIdSchema,
  paymentIdSchema,
  priceOrder,
  toOrderRows,
  type BranchId,
  type CommitOrderArgs,
  type DecidedMove,
  type ItemLineInput,
  type ModuleDefinition,
  type ModuleState,
  type OrderDetails,
  type PricedOrder,
  type SellableItem,
  type TillStaff,
} from '@stackpos/core';

/** One line of the test cart: whole units only. */
export interface CartLine {
  readonly item: SellableItem;
  readonly quantity: number;
}

/** Who sells what, where, under which modules. */
export interface TestSale {
  readonly modules: readonly ModuleDefinition[];
  readonly state: ModuleState;
  readonly module: string;
  readonly branchId: BranchId;
  readonly staff: TillStaff;
  readonly cart: readonly CartLine[];
}

/** A sale the rules refuse, with what to show. */
export class TestSaleRefused extends Error {
  override readonly name = 'TestSaleRefused';
}

function linesOf(cart: readonly CartLine[]): ItemLineInput[] {
  return cart.map(({ item, quantity }, index) => ({
    type: 'item',
    itemId: newId(orderItemIdSchema),
    lineNo: index + 1,
    strategy: 'unit',
    strategyInput: { unitPrice: item.unitPrice, quantityMilli: quantity * 1000, unit: item.unit },
    taxes: item.taxes,
  }));
}

function price(sale: Omit<TestSale, 'staff'>, lines: ItemLineInput[]): PricedOrder {
  const context = buildPricingContext({
    modules: sale.modules,
    state: sale.state,
    branchId: sale.branchId,
    taxRates: [],
  });
  const result = priceOrder({ kind: 'sale', module: sale.module, lines }, context);
  if (!result.ok) throw new TestSaleRefused(result.issues.map((issue) => issue.message).join(' '));
  return result.order;
}

/** The priced cart, for the total on screen. */
export function priceCart(sale: Omit<TestSale, 'staff'>): PricedOrder {
  return price(sale, linesOf(sale.cart));
}

/**
 * One cash sale paid in full, as the steps `commit_order` saves together: the order, the payment, and the move the
 * order makes by itself once it is paid (when its flow has one). Throws `TestSaleRefused` when a rule stops it.
 */
export function cashSale(sale: TestSale): CommitOrderArgs {
  const { branchId, module, staff } = sale;
  const lines = linesOf(sale.cart);
  const priced = price(sale, lines);
  const workflow = buildWorkflowContext({ modules: sale.modules, state: sale.state, branchId });
  const flow = workflow.flowFor({ module, kind: 'sale' });
  if (!flow) throw new TestSaleRefused('This version has no order flow for this module.');
  const actor = { userId: staff.userId, permissions: new Set(staff.permissions) };

  const allowed = <T extends { ok: boolean }>(decision: T): Extract<T, { ok: true }> => {
    if (decision.ok) return decision as Extract<T, { ok: true }>;
    const { blocks } = decision as unknown as { blocks: readonly { message: string }[] };
    throw new TestSaleRefused(blocks.map((block) => block.message).join(' '));
  };

  const created = allowed(
    decideOrderCreate(workflow, { order: { branchId, module, kind: 'sale' }, to: flow.initial, actor }),
  );
  const orderId = newId(orderIdSchema);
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
    lines: new Map(lines.map((line, index) => [line.itemId, sale.cart[index]!.item])),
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
          id: newId(paymentIdSchema),
          orderId,
          method: 'cash',
          amount: priced.total,
          tendered: priced.total,
          changeGiven: 0,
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
      activeLineCount: lines.length,
    },
    actor,
  );
  if (paid) {
    const { move } = allowed(paid);
    steps.push({ type: 'order.moved', payload: { transition: transition(move, true) }, phase: move.phase });
  }
  return { orderId, steps };
}
