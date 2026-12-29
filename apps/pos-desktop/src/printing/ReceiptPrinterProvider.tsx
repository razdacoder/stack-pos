import { corePermissions, type OrderId, type PrinterSettings, type SaleDrawer, type SaleReceipt } from '@stackpos/core';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { callCommand } from '../lib/commands.js';
import { useLiveCommand } from '../lib/use-live-command.js';
import { useTillStaff } from '../login/TillStaffProvider.js';
import { useSyncStatus } from '../sync-status/SyncStatusProvider.js';
import { printReceipt } from './print-jobs.js';

const printerSettings = () => callCommand('printer_settings');
/** The core tells of a new pairing or a wipe with this one, and the settings can change with both. */
const STATUS_CHANGED = 'sync_status_changed';
const DRAWER_STUCK = "The drawer didn't open. Use its key.";

interface ReceiptPrinterValue {
  /** How this till prints, or undefined while no printer is set up. */
  readonly settings: PrinterSettings | undefined;
  readonly save: (settings: PrinterSettings) => Promise<void>;
  /** The person logged in may open the drawer without a sale, and there is one. */
  readonly canOpenDrawer: boolean;
  /** A sale was saved: opens the drawer for cash, and prints its receipt when that is automatic. */
  readonly afterSale: (orderId: OrderId) => void;
  /** Next sale. A print that still runs finishes, but is not shown any more. */
  readonly forgetSale: () => void;
  /** How the receipt of the sale just made goes. */
  readonly receipt: SaleReceipt | undefined;
  readonly drawer: SaleDrawer | undefined;
}

const ReceiptPrinterContext = createContext<ReceiptPrinterValue | null>(null);

/** This till's receipt printer and cash drawer. */
export function useReceiptPrinter(): ReceiptPrinterValue {
  const value = useContext(ReceiptPrinterContext);
  if (!value) throw new Error('useReceiptPrinter needs a ReceiptPrinterProvider');
  return value;
}

/** One finished sale. A new object for each, so a late answer is matched to its own sale. */
interface Sale {
  readonly orderId: OrderId;
}
type ReceiptState = Pick<SaleReceipt, 'state' | 'problem' | 'isCopy'>;

/**
 * Prints receipts and opens the drawer (spec 0010, *Flow after a sale*). It starts only once a sale is saved, and
 * nothing here ever changes one.
 */
export function ReceiptPrinterProvider({ children }: { children: ReactNode }) {
  const { status } = useSyncStatus();
  const { person } = useTillStaff();
  const isActive = status?.state === 'active';
  const stored = useLiveCommand(printerSettings, STATUS_CHANGED, isActive);
  const settings = isActive ? stored.data?.settings : undefined;

  const sale = useRef<Sale | null>(null);
  const [receipt, setReceipt] = useState<ReceiptState>();
  const [drawer, setDrawer] = useState<{ canRetry: boolean }>();

  const print = useCallback(
    async (of: Sale) => {
      if (!settings) return;
      setReceipt((now) => ({ state: 'printing', isCopy: now?.isCopy ?? false }));
      let next: ReceiptState;
      try {
        const { outcome } = await printReceipt(of.orderId, settings);
        next = { state: outcome, isCopy: true };
      } catch (reason) {
        next = { state: 'failed', problem: commandMessage(reason), isCopy: false };
      }
      if (sale.current === of) setReceipt((now) => ({ ...next, isCopy: next.isCopy || (now?.isCopy ?? false) }));
    },
    [settings],
  );

  const openDrawer = useCallback(async (of: Sale, isRetry: boolean) => {
    try {
      const { opened } = await callCommand('open_drawer_for_sale', { orderId: of.orderId });
      if (sale.current !== of) return;
      // The first time, not opened means there was nothing to open. After a failure it means it is too late.
      setDrawer(isRetry && !opened ? { canRetry: false } : undefined);
    } catch {
      if (sale.current === of) setDrawer({ canRetry: true });
    }
  }, []);

  const afterSale = useCallback(
    (orderId: OrderId) => {
      const made: Sale = { orderId };
      sale.current = made;
      setDrawer(undefined);
      setReceipt({ state: 'off', isCopy: false });
      if (!settings) return;
      // Asked first, so it is first in the printer's queue. The receipt does not wait for its answer.
      void openDrawer(made, false);
      if (settings.autoPrint) void print(made);
    },
    [settings, openDrawer, print],
  );
  const forgetSale = useCallback(() => {
    sale.current = null;
    setReceipt(undefined);
    setDrawer(undefined);
  }, []);

  const reload = stored.reload;
  const save = useCallback(
    async (next: PrinterSettings) => {
      await callCommand('save_printer_settings', { settings: next });
      reload();
    },
    [reload],
  );

  const canOpenDrawer =
    settings !== undefined &&
    settings.drawer !== 'none' &&
    person !== null &&
    person.permissions.includes(corePermissions.drawerOpen);
  const value = useMemo<ReceiptPrinterValue>(() => {
    const now = () => sale.current;
    return {
      settings,
      save,
      canOpenDrawer,
      afterSale,
      forgetSale,
      receipt:
        settings && receipt
          ? {
              ...receipt,
              print: () => {
                const of = now();
                if (of && receipt.state !== 'printing') void print(of);
              },
            }
          : undefined,
      drawer:
        settings && drawer
          ? {
              problem: DRAWER_STUCK,
              ...(drawer.canRetry
                ? {
                    retry: () => {
                      const of = now();
                      if (of) void openDrawer(of, true);
                    },
                  }
                : {}),
            }
          : undefined,
    };
  }, [settings, save, canOpenDrawer, afterSale, forgetSale, receipt, drawer, print, openDrawer]);
  return <ReceiptPrinterContext.Provider value={value}>{children}</ReceiptPrinterContext.Provider>;
}
