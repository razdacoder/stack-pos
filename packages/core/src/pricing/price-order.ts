// priceOrder (spec 0006, *Pricing steps*): validate, resolve strategies, then the shared math in computeOrder,
// which verifyPricedOrder reuses on stored snapshots.
import { orderItemIdSchema } from '../values/ids.js';
import { money } from '../values/money.js';
import type { ChargeView } from './charges.js';
import type { PricingContext } from './context.js';
import { allocate } from './allocate.js';
import { issue, type PricingIssue } from './issues.js';
import {
  baseAmount,
  lineDiscountAmount,
  modifierAmount,
  taxRows,
  type ParsedDiscount,
  type ParsedModifier,
  type ParsedTax,
} from './lines.js';
import { BP_SCALE, isSafeAmount, roundHalfAwayFromZero, toSafeNumber } from './rounding.js';
import {
  chargeResultSchema,
  discountInputSchema,
  modifierInputSchema,
  pricedLineSchema,
  pricedOrderSchema,
  pricingInputShapeSchema,
  strategyResultSchema,
  taxSnapshotSchema,
  type DiscountInput,
  type ItemLineInput,
  type OrderKind,
  type PricedLine,
  type PricedOrder,
  type PricingInput,
  type TaxSnapshot,
} from './schemas.js';
import { PRICING_KEY } from './strategies.js';
import { PRICING_RULES_VERSION } from './version.js';

/** The outcome of `priceOrder`: a whole priced order, or every issue found (never a partial order). */
export type PricingResult = { ok: true; order: PricedOrder } | { ok: false; issues: PricingIssue[] };

/** An item line with its price inputs resolved (by a strategy, or from a stored snapshot). */
export interface ItemDraft {
  readonly itemId: string;
  readonly lineNo: number;
  readonly unitPrice: number;
  readonly quantityMilli: number;
  readonly unit: string;
  readonly modifiers: readonly ParsedModifier[];
  readonly taxes: readonly ParsedTax[];
  readonly discount?: ParsedDiscount;
  readonly voided: boolean;
}

/** A charge line to price: a fixed amount with its taxes, quantity 1000, unit `each`, no discount. */
export interface ChargeDraft {
  readonly itemId: string;
  readonly lineNo: number;
  readonly chargeKey: string;
  readonly chargeName: string;
  readonly amount: number;
  readonly taxes: readonly ParsedTax[];
}

/** Produces the charge lines once the item lines are priced. */
export type ChargeMaker = (
  view: ChargeView,
  usedLineNos: readonly number[],
) => {
  drafts: ChargeDraft[];
  issues: PricingIssue[];
};

/** Inputs to the shared math. */
export interface CoreInput {
  readonly kind: OrderKind;
  readonly items: readonly ItemDraft[];
  readonly orderDiscounts: readonly ParsedDiscount[];
  readonly returned: readonly PricedLine[];
  readonly charges: ChargeMaker;
}

interface DiscountRow {
  readonly scope: 'line' | 'order';
  readonly position: number;
  readonly lineNo?: number;
  readonly discount: ParsedDiscount;
  readonly amount: bigint;
}

const byLineNo = (a: { lineNo: number }, b: { lineNo: number }) => a.lineNo - b.lineNo;
const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Drops keys whose value is undefined, so outputs compare and serialize cleanly. */
function compact<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

function discountOutput(row: DiscountRow) {
  return compact({
    scope: row.scope,
    position: row.position,
    lineNo: row.lineNo,
    discountId: row.discount.discountId,
    name: row.discount.name,
    kind: row.discount.kind,
    value: row.discount.value,
    amount: row.amount,
    approvedByUserId: row.discount.approvedByUserId,
  });
}

/**
 * The shared pricing math (AC-2 to AC-7, AC-9, AC-12): line amounts, order discount allocation, tax, charge lines,
 * sign rules and totals. Pure and deterministic; used by `priceOrder` and `verifyPricedOrder`.
 */
export function computeOrder(input: CoreInput): PricingResult {
  const issues: PricingIssue[] = [];
  const num = (value: bigint, lineNo?: number): number => {
    if (isSafeAmount(value)) return toSafeNumber(value);
    issues.push(issue('money_out_of_range', `amount ${value} is outside the safe integer range`, lineNo));
    return 0;
  };

  // Sign rules (AC-10).
  if (input.kind === 'return') {
    for (const item of input.items) {
      issues.push(issue('return_line_not_negative', 'a return order holds returned lines only', item.lineNo));
    }
  }
  for (const line of input.returned) {
    if (line.quantityMilli >= 0) {
      issues.push(issue('return_line_not_negative', 'a returned line must have a negative quantity', line.lineNo));
    }
  }
  if (input.orderDiscounts.length > 0 && (input.kind === 'return' || input.returned.length > 0)) {
    issues.push(issue('order_discount_on_exchange', 'an order holding returned lines takes no order discount'));
  }

  // Base, modifiers, subtotal, line discount (AC-3, AC-4).
  const drafts = input.items.map((item) => {
    const q = BigInt(item.quantityMilli);
    if (q <= 0n) issues.push(issue('quantity_not_positive', 'an item line needs a positive quantity', item.lineNo));
    const base = baseAmount(BigInt(item.unitPrice), q);
    const modifiers = item.modifiers.map((m) => ({ modifier: m, amount: modifierAmount(m, q) }));
    const subtotal = modifiers.reduce((sum, m) => sum + m.amount, base);
    let lineDiscount = 0n;
    if (item.discount) {
      const amount = lineDiscountAmount(subtotal, item.discount);
      if (amount === undefined) {
        issues.push(issue('discount_exceeds_line', 'the discount is larger than the line', item.lineNo));
      } else {
        lineDiscount = amount;
      }
    }
    return { item, subtotal, lineDiscount, modifiers, ownDiscount: lineDiscount };
  });

  // Order discounts in sequence, each spread by largest remainder (AC-5).
  const discountRows: DiscountRow[] = [];
  for (const draft of drafts) {
    if (draft.item.discount) {
      discountRows.push({
        scope: 'line',
        position: 0,
        lineNo: draft.item.lineNo,
        discount: draft.item.discount,
        amount: draft.ownDiscount,
      });
    }
  }
  const active = drafts.filter((d) => !d.item.voided);
  input.orderDiscounts.forEach((discount, position) => {
    const weights = active.map((d) => ({ lineNo: d.item.lineNo, weight: d.subtotal - d.lineDiscount }));
    const remaining = weights.reduce((sum, w) => sum + w.weight, 0n);
    let amount: bigint;
    if (discount.kind === 'percent') {
      amount = roundHalfAwayFromZero(remaining * BigInt(discount.value), BP_SCALE);
    } else if (BigInt(discount.value) > remaining) {
      issues.push(issue('discount_exceeds_order', `order discount "${discount.name}" is larger than what remains`));
      amount = 0n;
    } else {
      amount = BigInt(discount.value);
    }
    allocate(amount, weights).forEach((share, index) => {
      const target = active[index];
      if (target) target.lineDiscount += share;
    });
    discountRows.push({ scope: 'order', position, discount, amount });
  });

  // Tax (AC-6) and the priced item lines.
  const itemLines = drafts.map((draft) => {
    const taxable = draft.subtotal - draft.lineDiscount;
    const tax = taxRows(taxable, draft.item.taxes);
    const lineNo = draft.item.lineNo;
    return {
      voided: draft.item.voided,
      net: taxable,
      total: taxable + tax.exclusive,
      line: compact({
        itemId: draft.item.itemId,
        lineNo,
        unitPrice: draft.item.unitPrice,
        quantityMilli: draft.item.quantityMilli,
        unit: draft.item.unit,
        lineSubtotal: num(draft.subtotal, lineNo),
        lineDiscount: num(draft.lineDiscount, lineNo),
        lineTax: num(tax.lineTax, lineNo),
        lineTotal: num(taxable + tax.exclusive, lineNo),
        voided: draft.item.voided,
        modifiers: draft.modifiers.map(({ modifier, amount }) => ({
          modifierId: modifier.modifierId,
          groupName: modifier.groupName,
          name: modifier.name,
          unitPrice: modifier.unitPrice,
          quantityMilli: modifier.quantityMilli,
          amount: num(amount, lineNo),
        })),
        taxes: taxOutput(tax.rows, (v) => num(v, lineNo)),
      }),
    };
  });
  if (issues.length > 0) return { ok: false, issues };

  // Charge lines (AC-9), from the item lines that are not voided.
  const shown = itemLines.filter((l) => !l.voided);
  const view: ChargeView = {
    lines: shown.map((l) => parseLine(l.line)),
    itemsNet: money(num(shown.reduce((sum, l) => sum + l.net, 0n))),
    itemsTotal: money(num(shown.reduce((sum, l) => sum + l.total, 0n))),
    taxRates: [],
  };
  const used = [...input.items.map((i) => i.lineNo), ...input.returned.map((l) => l.lineNo)];
  const made = input.charges(view, used);
  issues.push(...made.issues);
  // A charge comes back only through priceReturnLine; the recheck can meet a stored one that did not (AC-10).
  if (input.kind === 'return') {
    for (const charge of made.drafts) {
      issues.push(issue('return_line_not_negative', 'a return order holds returned lines only', charge.lineNo));
    }
  }
  const chargeLines = made.drafts.map((charge) => {
    const amount = BigInt(charge.amount);
    const tax = taxRows(amount, charge.taxes);
    return compact({
      itemId: charge.itemId,
      lineNo: charge.lineNo,
      unitPrice: charge.amount,
      quantityMilli: 1000,
      unit: 'each',
      lineSubtotal: num(amount, charge.lineNo),
      lineDiscount: 0,
      lineTax: num(tax.lineTax, charge.lineNo),
      lineTotal: num(amount + tax.exclusive, charge.lineNo),
      chargeKey: charge.chargeKey,
      chargeName: charge.chargeName,
      voided: false,
      modifiers: [],
      taxes: taxOutput(tax.rows, (v) => num(v, charge.lineNo)),
    });
  });

  // Totals over lines not voided (AC-7).
  const lines = [...itemLines.map((l) => l.line), ...chargeLines, ...input.returned].toSorted(byLineNo);
  let subtotal = 0n;
  let discountTotal = 0n;
  let taxTotal = 0n;
  let total = 0n;
  for (const line of lines) {
    if (line.voided) continue;
    subtotal += BigInt(line.lineSubtotal);
    discountTotal += BigInt(line.lineDiscount);
    taxTotal += BigInt(line.lineTax);
    total += BigInt(line.lineTotal);
  }
  const lineRows = discountRows.filter((r) => r.scope === 'line').toSorted((a, b) => (a.lineNo ?? 0) - (b.lineNo ?? 0));
  const orderRows = discountRows.filter((r) => r.scope === 'order');
  const raw = {
    pricingVersion: PRICING_RULES_VERSION,
    kind: input.kind,
    lines,
    discounts: [...lineRows, ...orderRows].map((row) => ({ ...discountOutput(row), amount: num(row.amount) })),
    subtotal: num(subtotal),
    discountTotal: num(discountTotal),
    taxTotal: num(taxTotal),
    total: num(total),
  };
  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, order: pricedOrderSchema.parse(raw) };
}

function taxOutput(
  rows: readonly { tax: ParsedTax; amount: bigint }[],
  num: (value: bigint) => number,
): { taxRateId: string; name: string; rateBp: number; inclusive: boolean; amount: number }[] {
  return rows
    .map(({ tax, amount }) => ({
      taxRateId: tax.taxRateId,
      name: tax.name,
      rateBp: tax.rateBp,
      inclusive: tax.inclusive,
      amount: num(amount),
    }))
    .toSorted((a, b) => byString(a.taxRateId, b.taxRateId));
}

function parseLine(line: unknown): PricedLine {
  return pricedLineSchema.parse(line);
}

// ---------------------------------------------------------------------------------------------------------------
// Input validation

function parseTaxes(taxes: readonly TaxSnapshot[] | undefined, lineNo: number, issues: PricingIssue[]): ParsedTax[] {
  const parsed: ParsedTax[] = [];
  const seen = new Set<string>();
  for (const tax of taxes ?? []) {
    const result = taxSnapshotSchema.safeParse(tax);
    if (!result.success) {
      issues.push(issue('input_invalid', 'a tax rate snapshot is malformed', lineNo));
      continue;
    }
    if (seen.has(result.data.taxRateId)) {
      issues.push(issue('tax_rate_duplicate', 'a tax rate appears twice on the line', lineNo));
      continue;
    }
    seen.add(result.data.taxRateId);
    parsed.push(result.data);
  }
  return parsed;
}

/** Validates a discount input; `discount_invalid` on a bad kind or value. */
export function parseDiscount(
  discount: DiscountInput,
  issues: PricingIssue[],
  lineNo?: number,
): ParsedDiscount | undefined {
  const result = discountInputSchema.safeParse(discount);
  if (!result.success) {
    issues.push(issue('discount_invalid', `discount "${discount.name}" has a bad kind or value`, lineNo));
    return undefined;
  }
  return compact({ ...result.data });
}

function resolveItem(line: ItemLineInput, ctx: PricingContext, issues: PricingIssue[]): ItemDraft | undefined {
  const lineNo = line.lineNo;
  const before = issues.length;
  const registered = ctx.strategies.get(line.strategy);
  let resolved: { unitPrice: number; quantityMilli: number; unit: string } | undefined;
  if (!registered || (registered.module !== null && !ctx.isEnabled(registered.module))) {
    issues.push(issue('pricing_strategy_unknown', `no enabled pricing strategy "${line.strategy}"`, lineNo));
  } else {
    // Module code, its schema included, may throw; anything it returns, `undefined` included, must parse.
    try {
      const parsedInput = registered.strategy.input.safeParse(line.strategyInput);
      if (!parsedInput.success) {
        issues.push(issue('strategy_input_invalid', `input for "${line.strategy}" is invalid`, lineNo));
      } else {
        const output: unknown = registered.strategy.resolve(parsedInput.data, {
          settings: ctx.settingsFor(registered.module),
        });
        const parsedOutput = strategyResultSchema.safeParse(output);
        if (!parsedOutput.success) {
          issues.push(issue('strategy_result_invalid', `strategy "${line.strategy}" returned a bad result`, lineNo));
        } else if (parsedOutput.data.quantityMilli <= 0) {
          issues.push(issue('quantity_not_positive', 'an item line needs a positive quantity', lineNo));
        } else {
          resolved = parsedOutput.data;
        }
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      issues.push(issue('strategy_failed', `strategy "${line.strategy}" failed: ${reason}`, lineNo));
    }
  }

  const modifiers: ParsedModifier[] = [];
  for (const modifier of line.modifiers ?? []) {
    const result = modifierInputSchema.safeParse(modifier);
    if (result.success) modifiers.push(result.data);
    else issues.push(issue('input_invalid', `modifier "${modifier.name}" is malformed`, lineNo));
  }
  const taxes = parseTaxes(line.taxes, lineNo, issues);
  const lineDiscounts = line.discounts ?? [];
  if (lineDiscounts.length > 1) {
    issues.push(issue('multiple_line_discounts', 'a line takes at most one line discount', lineNo));
  }
  const first = lineDiscounts[0];
  const discount = first ? parseDiscount(first, issues, lineNo) : undefined;
  if (issues.length > before || !resolved) return undefined;
  return compact({
    itemId: line.itemId,
    lineNo,
    unitPrice: resolved.unitPrice,
    quantityMilli: resolved.quantityMilli,
    unit: resolved.unit,
    modifiers,
    taxes,
    discount,
    voided: line.voided === true,
  });
}

/** Checks the outer shape of the input (*Pricing steps*, step 1); names the line when the problem is inside one. */
function shapeIssues(input: PricingInput): PricingIssue[] {
  const result = pricingInputShapeSchema.safeParse(input);
  if (result.success) return [];
  return result.error.issues.map(({ path }) => {
    const [list, index] = path;
    const line = list === 'lines' && typeof index === 'number' ? input.lines[index] : undefined;
    const lineNo = line?.type === 'item' && Number.isSafeInteger(line.lineNo) ? line.lineNo : undefined;
    return issue('input_invalid', `${path.join('.') || 'the input'} is malformed`, lineNo);
  });
}

/**
 * Prices an order (spec 0006). Pure and deterministic: the till and the server get the same `PricedOrder` for
 * the same input and context. Never throws for bad business input or bad module code; returns every issue found.
 */
export function priceOrder(input: PricingInput, ctx: PricingContext): PricingResult {
  const issues = shapeIssues(input);
  if (issues.length > 0) return { ok: false, issues };
  const items: ItemDraft[] = [];
  const returned: PricedLine[] = [];
  const lineNos: number[] = [];

  for (const line of input.lines) {
    if (line.type === 'item') {
      if (!Number.isSafeInteger(line.lineNo) || line.lineNo < 1) {
        issues.push(issue('input_invalid', 'a line number must be a whole number from 1'));
        continue;
      }
      if (!orderItemIdSchema.safeParse(line.itemId).success) {
        issues.push(issue('input_invalid', 'the item ID is malformed', line.lineNo));
      }
      lineNos.push(line.lineNo);
      const draft = resolveItem(line, ctx, issues);
      if (draft) items.push(draft);
    } else {
      const parsed = pricedLineSchema.safeParse(line.line);
      if (!parsed.success) {
        issues.push(issue('input_invalid', 'a returned line is malformed'));
        continue;
      }
      lineNos.push(parsed.data.lineNo);
      returned.push(parsed.data);
    }
  }

  const chargeRefs = new Map<string, { itemId: string; lineNo: number }>();
  for (const ref of input.chargeLines ?? []) {
    if (!PRICING_KEY.test(ref.chargeKey) || !Number.isSafeInteger(ref.lineNo) || ref.lineNo < 1) {
      issues.push(issue('input_invalid', `charge line "${ref.chargeKey}" is malformed`));
      continue;
    }
    if (!orderItemIdSchema.safeParse(ref.itemId).success) {
      issues.push(issue('input_invalid', `charge line "${ref.chargeKey}" has a malformed item ID`, ref.lineNo));
    }
    if ((ref.discounts ?? []).length > 0) {
      issues.push(issue('line_discount_on_charge', 'a charge line takes no discount', ref.lineNo));
    }
    lineNos.push(ref.lineNo);
    chargeRefs.set(ref.chargeKey, { itemId: ref.itemId, lineNo: ref.lineNo });
  }

  const seen = new Set<number>();
  for (const lineNo of lineNos) {
    if (seen.has(lineNo)) issues.push(issue('duplicate_line_no', `line number ${lineNo} is used twice`, lineNo));
    seen.add(lineNo);
  }

  const orderDiscounts: ParsedDiscount[] = [];
  for (const discount of input.orderDiscounts ?? []) {
    const parsed = parseDiscount(discount, issues);
    if (parsed) orderDiscounts.push(parsed);
  }
  if (issues.length > 0) return { ok: false, issues };

  const chargeLineNos = [...chargeRefs.values()].map((ref) => ref.lineNo);
  const charges: ChargeMaker = (view, used) => {
    const drafts: ChargeDraft[] = [];
    const chargeIssues: PricingIssue[] = [];
    if (input.kind !== 'sale' || !ctx.isEnabled(input.module)) return { drafts, issues: chargeIssues };
    let next = Math.max(0, ...used, ...chargeLineNos) + 1;
    const settings = ctx.settingsFor(input.module);
    for (const step of ctx.charges.get(input.module) ?? []) {
      let output: unknown;
      try {
        const options = step.options.safeParse(input.chargeOptions?.[step.key]);
        if (!options.success) {
          chargeIssues.push(issue('charge_options_invalid', `options for charge "${step.key}" are invalid`));
          continue;
        }
        output = step.compute({ ...view, taxRates: ctx.taxRates }, options.data, { settings });
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'unknown error';
        chargeIssues.push(issue('charge_invalid', `charge "${step.key}" failed: ${reason}`));
        continue;
      }
      if (output === undefined) continue;
      const parsed = chargeResultSchema.safeParse(output);
      if (!parsed.success || parsed.data.chargeKey !== step.key) {
        chargeIssues.push(issue('charge_invalid', `charge "${step.key}" returned a bad result`));
        continue;
      }
      const ref = chargeRefs.get(step.key);
      const placed = ref ?? { itemId: ctx.newItemId(), lineNo: next++ };
      if (!Number.isSafeInteger(placed.lineNo)) {
        chargeIssues.push(issue('input_invalid', `no line number is left for charge "${step.key}"`));
        continue;
      }
      const taxes = parseTaxes(parsed.data.taxes, placed.lineNo, chargeIssues);
      drafts.push({
        itemId: placed.itemId,
        lineNo: placed.lineNo,
        chargeKey: step.key,
        chargeName: parsed.data.name,
        amount: parsed.data.amount,
        taxes,
      });
    }
    return { drafts, issues: chargeIssues };
  };

  return computeOrder({ kind: input.kind, items, orderDiscounts, returned, charges });
}
