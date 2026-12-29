import type { z } from 'zod';
import { appInfoArgsSchema, appInfoSchema } from './app-info.js';
import { brandingStateArgsSchema, brandingStateSchema } from './branding-state.js';
import { moduleStateArgsSchema, moduleStateSchema } from './module-state.js';
import {
  currentStaffArgsSchema,
  currentStaffResultSchema,
  logInArgsSchema,
  logOutArgsSchema,
  logOutResultSchema,
} from './login.js';
import {
  commitOrderArgsSchema,
  commitOrderResultSchema,
  getOrderArgsSchema,
  listOrdersArgsSchema,
  listOrdersResultSchema,
  listStaffArgsSchema,
  listStaffResultSchema,
  sellableItemsArgsSchema,
  sellableItemsResultSchema,
  takeOverOrderArgsSchema,
  tillOrderSchema,
  tillOrderSummarySchema,
  tillStaffSchema,
} from './orders.js';
import {
  findPrintersArgsSchema,
  findPrintersResultSchema,
  openDrawerArgsSchema,
  openDrawerForSaleArgsSchema,
  openDrawerForSaleResultSchema,
  openDrawerResultSchema,
  printerSettingsArgsSchema,
  printerSettingsResultSchema,
  printReceiptArgsSchema,
  printReceiptResultSchema,
  receiptFactsArgsSchema,
  receiptFactsSchema,
  savePrinterSettingsArgsSchema,
  savePrinterSettingsResultSchema,
  testPrintArgsSchema,
  testPrintResultSchema,
} from './printing.js';
import {
  pairTillArgsSchema,
  resetStoreArgsSchema,
  setServerAddressArgsSchema,
  syncNowArgsSchema,
  syncStatusArgsSchema,
  syncStatusSchema,
} from './sync.js';

/** Every Tauri command the webview may call: its args and result schemas. The Rust side must register each. */
export const tauriCommands = {
  app_info: { args: appInfoArgsSchema, result: appInfoSchema },
  module_state: { args: moduleStateArgsSchema, result: moduleStateSchema },
  branding_state: { args: brandingStateArgsSchema, result: brandingStateSchema },
  pair_till: { args: pairTillArgsSchema, result: syncStatusSchema },
  sync_status: { args: syncStatusArgsSchema, result: syncStatusSchema },
  sync_now: { args: syncNowArgsSchema, result: syncStatusSchema },
  set_server_address: { args: setServerAddressArgsSchema, result: syncStatusSchema },
  reset_store: { args: resetStoreArgsSchema, result: syncStatusSchema },
  commit_order: { args: commitOrderArgsSchema, result: commitOrderResultSchema },
  take_over_order: { args: takeOverOrderArgsSchema, result: tillOrderSummarySchema },
  get_order: { args: getOrderArgsSchema, result: tillOrderSchema },
  list_orders: { args: listOrdersArgsSchema, result: listOrdersResultSchema },
  sellable_items: { args: sellableItemsArgsSchema, result: sellableItemsResultSchema },
  list_staff: { args: listStaffArgsSchema, result: listStaffResultSchema },
  log_in: { args: logInArgsSchema, result: tillStaffSchema },
  log_out: { args: logOutArgsSchema, result: logOutResultSchema },
  current_staff: { args: currentStaffArgsSchema, result: currentStaffResultSchema },
  printer_settings: { args: printerSettingsArgsSchema, result: printerSettingsResultSchema },
  save_printer_settings: { args: savePrinterSettingsArgsSchema, result: savePrinterSettingsResultSchema },
  find_printers: { args: findPrintersArgsSchema, result: findPrintersResultSchema },
  test_print: { args: testPrintArgsSchema, result: testPrintResultSchema },
  receipt_facts: { args: receiptFactsArgsSchema, result: receiptFactsSchema },
  print_receipt: { args: printReceiptArgsSchema, result: printReceiptResultSchema },
  open_drawer_for_sale: { args: openDrawerForSaleArgsSchema, result: openDrawerForSaleResultSchema },
  open_drawer: { args: openDrawerArgsSchema, result: openDrawerResultSchema },
} as const satisfies Record<string, { args: z.ZodObject; result: z.ZodType }>;

export type TauriCommandName = keyof typeof tauriCommands;
