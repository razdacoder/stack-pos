import { negateMoney } from '../values/money.js';
import type { ParsedDiscount } from './lines.js';
import { computeOrder, type ChargeDraft, type ItemDraft } from './price-order.js';
import { priceReturnLine } from './returns.js';
import { pricedLineSchema, type PricedDiscount, type PricedLine, type PricedOrder } from './schemas.js';
import { KNOWN_PRICING_VERSIONS } from './version.js';

type Scalar = string | number | boolean | null;

/** One field where the stored order differs from the recompute. `actual` is the stored value. */
export interface PricingDifference {
  readonly path: string;
  readonly expected: Scalar;
  readonly actual: Scalar;
}

/** Why a stored order could not be checked yet; not a conflict. */
export type UnverifiableReason = 'original_line_missing' | 'pricing_version_unknown';

/** The outcome of `verifyPricedOrder` (spec 0006, AC-13). */
export type VerifyResult =
  | { ok: true }
  | { ok: false; differences: PricingDifference[] }
  | { ok: 'unverifiable'; reason: UnverifiableReason; detail: string };

/** What the recheck needs besides the stored order. */
export interface VerifyOptions {
  /** The original sale lines of any returned lines, by their `itemId`. */
  readonly originals?: ReadonlyMap<string, PricedLine>;
  /** Every registered charge key (`PricingContext.chargeKeys`). */
  readonly chargeKeys: ReadonlySet<string>;
}

const byString = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Sorts lines by `lineNo`, taxes by `taxRateId`, discounts as AC-5 orders them. */
function canonical(order: PricedOrder): PricedOrder {
  const lines = [...order.lines]
    .toSorted((a, b) => a.lineNo - b.lineNo)
    .map((line) => ({ ...line, taxes: [...line.taxes].toSorted((a, b) => byString(a.taxRateId, b.taxRateId)) }));
  const lineDiscounts = order.discounts
    .filter((d) => d.scope === 'line')
    .toSorted((a, b) => (a.lineNo ?? 0) - (b.lineNo ?? 0));
  const orderDiscounts = order.discounts.filter((d) => d.scope === 'order').toSorted((a, b) => a.position - b.position);
  return { ...order, lines, discounts: [...lineDiscounts, ...orderDiscounts] };
}

function toParsedDiscount(d: PricedDiscount): ParsedDiscount {
  return {
    ...(d.discountId === undefined ? {} : { discountId: d.discountId }),
    name: d.name,
    kind: d.kind,
    value: d.value,
    ...(d.approvedByUserId === undefined ? {} : { approvedByUserId: d.approvedByUserId }),
  };
}

const isReturned = (line: PricedLine) => line.originalItemId !== undefined && line.quantityMilli < 0;

/**
 * Stands in for a returned line's missing original: the line itself with its signs turned round. Returning it in
 * full takes the line's subtotal, discount and modifiers as given and works its tax and total out again.
 */
function asSold(line: PricedLine): PricedLine {
  return pricedLineSchema.parse({
    ...line,
    itemId: line.originalItemId,
    quantityMilli: 0 - line.quantityMilli,
    lineSubtotal: negateMoney(line.lineSubtotal),
    lineDiscount: negateMoney(line.lineDiscount),
    modifiers: line.modifiers.map((m) => ({ ...m, amount: negateMoney(m.amount) })),
  });
}

/**
 * Rechecks a stored order from its own snapshots (spec 0006, AC-13): unit prices, quantities, modifier, tax and
 * discount rows, the original lines of returned lines, and charge amounts taken as given. Never reads the catalog.
 * Zero tolerance: one kobo is a difference. Returns `unverifiable` when the order was priced by rules this engine
 * does not know, or when an original line is missing and everything that can be checked without it agrees; any
 * difference found wins, so a missing original never hides one.
 */
export function verifyPricedOrder(order: PricedOrder, options: VerifyOptions): VerifyResult {
  if (!KNOWN_PRICING_VERSIONS.includes(order.pricingVersion)) {
    return {
      ok: 'unverifiable',
      reason: 'pricing_version_unknown',
      detail: `pricing version ${order.pricingVersion} is not known to this engine`,
    };
  }
  const stored = canonical(order);
  const differences: PricingDifference[] = [];
  const items: ItemDraft[] = [];
  const charges: ChargeDraft[] = [];
  const returned: PricedLine[] = [];
  const missing: string[] = [];

  for (const line of stored.lines) {
    if (isReturned(line)) {
      const original = options.originals?.get(line.originalItemId ?? '');
      if (!original) missing.push(`original line ${line.originalItemId ?? ''} of line ${line.lineNo} is not available`);
      const redo = priceReturnLine(original ?? asSold(line), line.quantityMilli, line.itemId, line.lineNo);
      if (redo.ok) {
        returned.push({ ...redo.line, voided: line.voided });
      } else {
        differences.push({
          path: `lines[lineNo=${line.lineNo}]`,
          expected: 'a valid return of its original line',
          actual: redo.issues.map((i) => i.code).join(','),
        });
      }
    } else if (line.chargeKey !== undefined) {
      if (!options.chargeKeys.has(line.chargeKey)) {
        differences.push({
          path: `lines[lineNo=${line.lineNo}].chargeKey`,
          expected: 'a registered charge key',
          actual: line.chargeKey,
        });
      }
      charges.push({
        itemId: line.itemId,
        lineNo: line.lineNo,
        chargeKey: line.chargeKey,
        chargeName: line.chargeName ?? '',
        amount: line.unitPrice,
        taxes: line.taxes,
      });
    } else {
      const own = stored.discounts.find((d) => d.scope === 'line' && d.lineNo === line.lineNo);
      items.push({
        itemId: line.itemId,
        lineNo: line.lineNo,
        unitPrice: line.unitPrice,
        quantityMilli: line.quantityMilli,
        unit: line.unit,
        modifiers: line.modifiers,
        taxes: line.taxes,
        ...(own ? { discount: toParsedDiscount(own) } : {}),
        voided: line.voided,
      });
    }
  }

  const result = computeOrder({
    kind: stored.kind,
    items,
    orderDiscounts: stored.discounts.filter((d) => d.scope === 'order').map(toParsedDiscount),
    returned,
    charges: () => ({ drafts: charges, issues: [] }),
  });
  if (!result.ok) {
    differences.push({
      path: 'order',
      expected: 'no pricing issues',
      actual: result.issues.map((i) => i.code).join(','),
    });
    return { ok: false, differences };
  }
  diff('', result.order, stored, differences);
  if (differences.length > 0) return { ok: false, differences };
  if (missing.length > 0) return { ok: 'unverifiable', reason: 'original_line_missing', detail: missing.join('; ') };
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------------
// Field by field comparison

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scalar(value: unknown): Scalar {
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return 'present';
}

/** Arrays matched by a key field; the rest by position. */
const arrayKeys: Record<string, string> = { lines: 'lineNo', taxes: 'taxRateId' };

function diff(path: string, expected: unknown, actual: unknown, out: PricingDifference[]): void {
  if (Array.isArray(expected) && Array.isArray(actual)) {
    const name = path.slice(path.lastIndexOf('.') + 1);
    const keyField = arrayKeys[name];
    const keyOf = (value: unknown, index: number): string =>
      keyField && isObject(value) ? `${keyField}=${String(value[keyField])}` : String(index);
    const left = new Map(expected.map((v, i) => [keyOf(v, i), v] as const));
    const right = new Map(actual.map((v, i) => [keyOf(v, i), v] as const));
    for (const key of new Set([...left.keys(), ...right.keys()])) {
      diff(`${path}[${key}]`, left.get(key), right.get(key), out);
    }
    return;
  }
  if (isObject(expected) && isObject(actual)) {
    for (const key of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
      diff(path === '' ? key : `${path}.${key}`, expected[key], actual[key], out);
    }
    return;
  }
  if (isObject(expected) || isObject(actual) || Array.isArray(expected) || Array.isArray(actual)) {
    if (scalar(expected) !== scalar(actual)) out.push({ path, expected: scalar(expected), actual: scalar(actual) });
    return;
  }
  if (expected !== actual) out.push({ path, expected: scalar(expected), actual: scalar(actual) });
}
