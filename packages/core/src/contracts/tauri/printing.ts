// Receipt printing and the cash drawer (spec 0010). The webview builds a `ReceiptDocument` of finished text; Rust only
// lays it out, draws it and sends it.
import { z } from 'zod';
import { safeCountSchema } from '../../values/count.js';
import { currencySchema } from '../../values/currency.js';
import { orderIdSchema } from '../../values/ids.js';
import { contract } from '../registry.js';
import { tillOrderSchema } from './orders.js';

const alignSchema = z.enum(['start', 'center']).meta({ title: 'ReceiptAlign' });
const sizeSchema = z.enum(['normal', 'large']).meta({ title: 'ReceiptSize' });

/** One piece of a receipt, from top to bottom. */
export const receiptBlockSchema = contract(
  z.discriminatedUnion('type', [
    /** The cached logo, or `fallback` in large bold when there is none or in text mode. */
    z.object({ type: z.literal('logo'), fallback: z.string() }).meta({ title: 'ReceiptLogo' }),
    z
      .object({ type: z.literal('text'), text: z.string(), align: alignSchema, size: sizeSchema, bold: z.boolean() })
      .meta({ title: 'ReceiptText' }),
    /** Text at both edges. `start` wraps in the space `end` leaves. */
    z
      .object({ type: z.literal('pair'), start: z.string(), end: z.string(), size: sizeSchema, bold: z.boolean() })
      .meta({ title: 'ReceiptPair' }),
    z.object({ type: z.literal('rule') }).meta({ title: 'ReceiptRule' }),
    z.object({ type: z.literal('barcode'), value: z.string() }).meta({ title: 'ReceiptBarcode' }),
    /** A mark at the first and last dot of the paper, for the test print. */
    z.object({ type: z.literal('edges') }).meta({ title: 'ReceiptEdges' }),
  ]),
  { id: 'ReceiptBlock', boundary: 'tauri' },
);
export type ReceiptBlock = z.infer<typeof receiptBlockSchema>;

/** A receipt ready to print. Every amount in it is finished text. */
export const receiptDocumentSchema = contract(
  z.object({
    blocks: z.array(receiptBlockSchema),
    /** Rust prints this at the top when the print is a copy. */
    copyLabel: z.string(),
  }),
  { id: 'ReceiptDocument', boundary: 'tauri' },
);
export type ReceiptDocument = z.infer<typeof receiptDocumentSchema>;

/** `picture` prints every character on any printer. `text` is for slow connections. */
export const printModeSchema = contract(z.enum(['picture', 'text']), { id: 'PrintMode', boundary: 'tauri' });
export type PrintMode = z.infer<typeof printModeSchema>;

/** The dots across the paper that a printer may have: 80 mm, 80 mm with a narrow print, 58 mm. */
export const PAPER_DOTS = [576, 512, 384] as const;
export const BAUD_RATES = [9600, 19200, 38400, 57600, 115200] as const;

export const printerConnectionSchema = contract(
  z.discriminatedUnion('type', [
    /** A printer installed in the operating system, by the system's name for it. */
    z.object({ type: z.literal('system'), name: z.string() }).meta({ title: 'SystemPrinter' }),
    z.object({ type: z.literal('network'), host: z.string(), port: safeCountSchema }).meta({ title: 'NetworkPrinter' }),
    /** A serial port, which is also how a paired classic Bluetooth printer shows up. */
    z.object({ type: z.literal('serial'), port: z.string(), baud: safeCountSchema }).meta({ title: 'SerialPrinter' }),
  ]),
  { id: 'PrinterConnection', boundary: 'tauri' },
);
export type PrinterConnection = z.infer<typeof printerConnectionSchema>;

/** How this till prints. Kept on the till only. */
export const printerSettingsSchema = contract(
  z.object({
    connection: printerConnectionSchema,
    /** One of `PAPER_DOTS`. */
    dots: safeCountSchema,
    mode: printModeSchema,
    cutter: z.boolean(),
    /** The pin of the printer's drawer port. */
    drawer: z.enum(['none', 'pin2', 'pin5']).meta({ title: 'DrawerPin' }),
    autoPrint: z.boolean(),
  }),
  { id: 'PrinterSettings', boundary: 'tauri' },
);
export type PrinterSettings = z.infer<typeof printerSettingsSchema>;

/** What the settings form starts with. Nothing is stored until Save. */
export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = printerSettingsSchema.parse({
  connection: { type: 'network', host: '', port: 9100 },
  dots: 576,
  mode: 'picture',
  cutter: true,
  drawer: 'pin2',
  autoPrint: true,
});

/** `printer_settings`: absent while no printer is set up. */
export const printerSettingsArgsSchema = contract(z.object({}), { id: 'PrinterSettingsArgs', boundary: 'tauri' });
export const printerSettingsResultSchema = contract(z.object({ settings: printerSettingsSchema.optional() }), {
  id: 'PrinterSettingsResult',
  boundary: 'tauri',
});

/** `save_printer_settings`: needs `tills.manage`. Answers with the settings as stored. */
export const savePrinterSettingsArgsSchema = contract(z.object({ settings: printerSettingsSchema }), {
  id: 'SavePrinterSettingsArgs',
  boundary: 'tauri',
});
export const savePrinterSettingsResultSchema = contract(z.object({ settings: printerSettingsSchema }), {
  id: 'SavePrinterSettingsResult',
  boundary: 'tauri',
});

/** `find_printers`: what this computer knows. Not every serial port is listed. */
export const findPrintersArgsSchema = contract(z.object({}), { id: 'FindPrintersArgs', boundary: 'tauri' });
export const findPrintersResultSchema = contract(
  z.object({
    system: z.array(z.object({ name: z.string(), isDefault: z.boolean() }).meta({ title: 'InstalledPrinter' })),
    serialPorts: z.array(z.string()),
  }),
  { id: 'FindPrintersResult', boundary: 'tauri' },
);
export type FindPrintersResult = z.infer<typeof findPrintersResultSchema>;

/** `printed`: the printer confirmed it. `sent`: it can't tell. */
export const printOutcomeSchema = contract(z.enum(['printed', 'sent']), { id: 'PrintOutcome', boundary: 'tauri' });
export type PrintOutcome = z.infer<typeof printOutcomeSchema>;

/** `test_print`: with `settings` it tries them before they are saved, which needs `tills.manage`. */
export const testPrintArgsSchema = contract(
  z.object({ receipt: receiptDocumentSchema, settings: printerSettingsSchema.optional() }),
  { id: 'TestPrintArgs', boundary: 'tauri' },
);
export const testPrintResultSchema = contract(z.object({ outcome: printOutcomeSchema }), {
  id: 'TestPrintResult',
  boundary: 'tauri',
});

/** `receipt_facts`: everything a receipt shows, from the till's own store. */
export const receiptFactsArgsSchema = contract(z.object({ orderId: orderIdSchema }), {
  id: 'ReceiptFactsArgs',
  boundary: 'tauri',
});
export const receiptFactsSchema = contract(
  z.object({
    order: tillOrderSchema,
    /** Absent when the till does not know the person any more. */
    sellerName: z.string().optional(),
    businessName: z.string(),
    /** Whether the till holds the business's logo. Without one, the name takes its place. */
    hasLogo: z.boolean(),
    currency: currencySchema,
    locale: z.string(),
    /** The branch's, or else the business's. */
    timezone: z.string(),
    branch: z
      .object({
        name: z.string(),
        address: z.string().optional(),
        phoneNumber: z.string().optional(),
        receiptFooter: z.string().optional(),
      })
      .meta({ title: 'ReceiptBranch' }),
  }),
  { id: 'ReceiptFacts', boundary: 'tauri' },
);
export type ReceiptFacts = z.infer<typeof receiptFactsSchema>;

/** `print_receipt`: Rust decides whether it is a copy. */
export const printReceiptArgsSchema = contract(z.object({ orderId: orderIdSchema, receipt: receiptDocumentSchema }), {
  id: 'PrintReceiptArgs',
  boundary: 'tauri',
});
export const printReceiptResultSchema = contract(z.object({ outcome: printOutcomeSchema, copy: z.boolean() }), {
  id: 'PrintReceiptResult',
  boundary: 'tauri',
});

export type PrintReceiptResult = z.infer<typeof printReceiptResultSchema>;

/** `open_drawer_for_sale`: `opened` is false when there was nothing to open, which is not a failure. */
export const openDrawerForSaleArgsSchema = contract(z.object({ orderId: orderIdSchema }), {
  id: 'OpenDrawerForSaleArgs',
  boundary: 'tauri',
});
export const openDrawerForSaleResultSchema = contract(z.object({ opened: z.boolean() }), {
  id: 'OpenDrawerForSaleResult',
  boundary: 'tauri',
});

/** `open_drawer`: without a sale. Needs `drawer.open`, and leaves a record. */
export const openDrawerArgsSchema = contract(z.object({}), { id: 'OpenDrawerArgs', boundary: 'tauri' });
export const openDrawerResultSchema = contract(z.object({}), { id: 'OpenDrawerResult', boundary: 'tauri' });
