import {
  buildReceipt,
  buildTestReceipt,
  currencySchema,
  nowTimestamp,
  type Branding,
  type OrderId,
  type PrinterSettings,
  type PrintOutcome,
  type PrintReceiptResult,
  type TillIdentity,
} from '@stackpos/core';
import { callCommand } from '../lib/commands.js';

/** Prints an order's receipt from what the till stored, never from what is on screen (spec 0010, AC-3). */
export async function printReceipt(orderId: OrderId, { mode }: PrinterSettings): Promise<PrintReceiptResult> {
  const facts = await callCommand('receipt_facts', { orderId });
  return callCommand('print_receipt', { orderId, receipt: buildReceipt(facts, mode) });
}

/** Prints the test page: on the saved printer, or with `trying` settings that are not saved yet (AC-8). */
export async function printTest(
  till: TillIdentity,
  {
    name,
    locale,
    currencyCode,
    currencyMinorUnitDigits,
  }: Pick<Branding, 'name' | 'locale' | 'currencyCode' | 'currencyMinorUnitDigits'>,
  saved: PrinterSettings | undefined,
  trying?: PrinterSettings,
): Promise<PrintOutcome> {
  const mode = (trying ?? saved)?.mode ?? 'picture';
  const currency = currencySchema.parse({ code: currencyCode, minorUnitDigits: currencyMinorUnitDigits });
  const receipt = buildTestReceipt(
    { businessName: name, tillName: till.name, tillCode: till.code, currency, locale, at: nowTimestamp() },
    mode,
  );
  const { outcome } = await callCommand('test_print', { receipt, ...(trying ? { settings: trying } : {}) });
  return outcome;
}

/** `printed` only when the printer confirmed it (AC-11). */
export function outcomeText(outcome: PrintOutcome): string {
  return outcome === 'printed' ? 'Printed' : 'Sent to the printer';
}
