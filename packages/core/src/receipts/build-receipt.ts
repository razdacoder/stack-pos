import type { PrintMode, ReceiptBlock, ReceiptDocument, ReceiptFacts } from '../contracts/tauri/printing.js';
import { orderNumber } from '../sync/order-number.js';
import type { Currency } from '../values/currency.js';
import { formatDecimal, formatMoney } from '../values/money-format.js';
import type { Timestamp } from '../values/timestamp.js';
import { paymentMethodName, receiptWords } from './words.js';

type Pair = Extract<ReceiptBlock, { type: 'pair' }>;
type OrderRows = ReceiptFacts['order']['rows'];
type TaxRow = OrderRows['taxes'][number];
interface TaxLine {
  readonly label: string;
  readonly inclusive: boolean;
  readonly amount: number;
}

const RULE: ReceiptBlock = { type: 'rule' };
/** A unit that says nothing, so it is not printed. */
const PLAIN_UNIT = 'each';

const centered = (text: string, look: { large?: boolean; bold?: boolean } = {}): ReceiptBlock => ({
  type: 'text',
  text,
  align: 'center',
  size: look.large ? 'large' : 'normal',
  bold: look.bold ?? false,
});
const line = (text: string): ReceiptBlock => ({ type: 'text', text, align: 'start', size: 'normal', bold: false });
const pair = (start: string, end: string): Pair => ({ type: 'pair', start, end, size: 'normal', bold: false });

/** Formats money for a print mode: a printer drawing its own text lacks most currency signs. */
export function receiptMoney(currency: Currency, locale: string, mode: PrintMode): (minor: number) => string {
  return (minor) =>
    formatMoney(minor, {
      currencyCode: currency.code,
      minorUnitDigits: currency.minorUnitDigits,
      locale,
      currencyDisplay: mode === 'text' ? 'code' : 'symbol',
    });
}

/** `24 Dec 2026, 11:15`, on the wall clock of the shop. */
export function receiptTime(at: Timestamp | string, locale: string, timezone: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: timezone }).format(
    new Date(at),
  );
}

/** The logo and names at the top, and where the shop is. */
export function receiptHead({
  businessName,
  hasLogo,
  branch,
}: Pick<ReceiptFacts, 'businessName' | 'hasLogo' | 'branch'>): ReceiptBlock[] {
  return [
    { type: 'logo', fallback: businessName },
    // Without a logo the fallback has already said it.
    ...(hasLogo ? [centered(businessName, { bold: true })] : []),
    centered(branch.name),
    ...(branch.address ? [centered(branch.address)] : []),
    ...(branch.phoneNumber ? [centered(receiptWords.phone(branch.phoneNumber))] : []),
  ];
}

/** Adds up each tax over the lines, by name, rate and whether the price includes it, in the order they come. */
function taxLines(taxes: readonly TaxRow[], locale: string): TaxLine[] {
  const totals = new Map<string, TaxLine>();
  for (const { name, rateBp, inclusive, amount } of taxes) {
    const key = JSON.stringify([name, rateBp, inclusive]);
    const label = `${name} ${formatDecimal(rateBp, 2, locale)}%`;
    totals.set(key, { label, inclusive, amount: (totals.get(key)?.amount ?? 0) + amount });
  }
  return [...totals.values()].filter((tax) => tax.amount !== 0);
}

/**
 * A receipt for a stored order (spec 0010). Every amount comes from the order as saved, never from a cart, and is
 * finished text: whoever prints it never works out a number.
 */
export function buildReceipt(facts: ReceiptFacts, mode: PrintMode): ReceiptDocument {
  const { order, currency, locale, timezone, branch } = facts;
  const { summary, rows, payments } = order;
  const text = mode === 'text';
  const amount = receiptMoney(currency, locale, mode);
  const items = rows.items.filter((item) => item.voidedAt === undefined);
  const live = new Set(items.map((item) => item.id));
  const taxes = taxLines(
    rows.taxes.filter((tax) => live.has(tax.orderItemId)),
    locale,
  );
  const added = taxes.filter((tax) => !tax.inclusive);
  const included = taxes.filter((tax) => tax.inclusive);
  const { subtotal, discountTotal, total } = rows.order;
  const number = orderNumber(summary.tillCode, summary.orderSeq);

  const itemBlocks = items.flatMap((item): ReceiptBlock[] => {
    const unit = item.unit === PLAIN_UNIT ? '' : ` ${item.unit}`;
    const quantity = `${formatDecimal(item.quantityMilli, 3, locale)}${unit}`;
    return [
      line(item.variantName ? `${item.productName} (${item.variantName})` : item.productName),
      pair(`${quantity} x ${amount(item.unitPrice)}`, amount(item.lineSubtotal)),
      ...rows.modifiers
        .filter((modifier) => modifier.orderItemId === item.id)
        // Already inside the line's amount, so in brackets.
        .map((modifier) => pair(`+ ${modifier.name}`, `(${amount(modifier.amount)})`)),
    ];
  });

  const paid = payments
    .filter((payment) => payment.status === 'succeeded')
    .flatMap((payment): ReceiptBlock[] => [
      pair(paymentMethodName(payment.method), amount(payment.tendered ?? payment.amount)),
      ...(payment.changeGiven === undefined ? [] : [pair(receiptWords.change, amount(payment.changeGiven))]),
    ]);

  // With nothing between them the subtotal would only repeat the total.
  const hasSteps = discountTotal !== 0 || added.length > 0;
  return {
    copyLabel: receiptWords.copy,
    blocks: [
      ...receiptHead(text ? { ...facts, hasLogo: false } : facts),
      RULE,
      pair(receiptWords.order, number),
      line(receiptTime(rows.order.occurredAt, locale, timezone)),
      ...(facts.sellerName ? [pair(receiptWords.cashier, facts.sellerName)] : []),
      RULE,
      ...itemBlocks,
      RULE,
      ...(hasSteps ? [pair(receiptWords.subtotal, amount(subtotal))] : []),
      ...(discountTotal === 0 ? [] : [pair(receiptWords.discount, amount(0 - discountTotal))]),
      ...added.map((tax) => pair(tax.label, amount(tax.amount))),
      { ...pair(receiptWords.total, amount(total)), size: 'large', bold: true },
      ...paid,
      ...included.map((tax) => pair(receiptWords.includes(tax.label), amount(tax.amount))),
      ...(branch.receiptFooter ? [RULE, centered(branch.receiptFooter)] : []),
      { type: 'barcode', value: number },
    ],
  };
}

/** What a test print shows about this till. */
export interface TestReceiptFacts {
  readonly businessName: string;
  readonly tillName: string;
  readonly tillCode: string;
  readonly currency: Currency;
  readonly locale: string;
  readonly timezone?: string;
  readonly at: Timestamp;
}

/** A page that shows at once whether the paper width, the letters, the logo and the barcode are right (AC-8). */
export function buildTestReceipt(facts: TestReceiptFacts, mode: PrintMode): ReceiptDocument {
  const { businessName, tillName, tillCode, currency, locale, at } = facts;
  const timezone = facts.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return {
    copyLabel: receiptWords.copy,
    blocks: [
      { type: 'logo', fallback: businessName },
      centered(receiptWords.testTitle, { large: true, bold: true }),
      pair(receiptWords.till, `${tillName} (${tillCode})`),
      line(receiptTime(at, locale, timezone)),
      RULE,
      line(receiptWords.testEdges),
      { type: 'edges' },
      RULE,
      pair(receiptWords.testLetters, receiptMoney(currency, locale, mode)(1_234_567)),
      line('₦ ₵ Ṣọlá Ọlábísí Ɗanladi Ƙasim'),
      { type: 'barcode', value: orderNumber(tillCode, 0) },
    ],
  };
}
