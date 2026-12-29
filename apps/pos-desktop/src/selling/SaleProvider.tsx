import {
  cashSale,
  changeFor,
  EMPTY_CART,
  money,
  newSaleIds,
  orderNumber,
  priceCart,
  SaleRefused,
  type Cart,
  type FinishedSale,
  type Money,
  type SaleContext,
  type SaleIds,
  type SaleState,
  type TillOrder,
  type TillScreenProps,
  type TillStaff,
} from '@stackpos/core';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { callCommand, toCommandError } from '../lib/commands.js';
import { CATALOG_CHANGED, useLiveCommand } from '../lib/use-live-command.js';
import { useTillStaff } from '../login/TillStaffProvider.js';
import { useAppliedModules, useModuleHost } from '../module-host/ModuleHostProvider.js';
import { tillModules } from '../modules/registry.js';
import { useReceiptPrinter } from '../printing/ReceiptPrinterProvider.js';
import { useSyncStatus } from '../sync-status/SyncStatusProvider.js';

/** How often to ask what became of a sale whose saving got no clear answer. */
export const ASK_AGAIN_MS = 2_000;
const sellableItems = () => callCommand('sellable_items');
const definitions = Object.values(tillModules).map((entry) => entry.definition);

interface SaleValue {
  /** What the module's selling screen gets, or null while there is nothing to sell with yet. */
  readonly screen: TillScreenProps | null;
  /** Why the products could not be read, in words to show. */
  readonly itemsError: string | null;
  readonly reloadItems: () => void;
  /** Whose unfinished cart is waiting. */
  readonly owner: TillStaff | null;
  /** The cart may be cleared: no answer about it is still awaited. */
  readonly isSettled: boolean;
  readonly clear: () => void;
}

const SaleValueContext = createContext<SaleValue | null>(null);

/** The sale at this till: its cart, and how saving it goes. */
export function useSale(): SaleValue {
  const value = useContext(SaleValueContext);
  if (!value) throw new Error('useSale needs a SaleProvider');
  return value;
}

function finishedFrom({ summary, payments }: TillOrder, ids: SaleIds): FinishedSale {
  const paid = payments.find((payment) => payment.id === ids.paymentId);
  return {
    orderNumber: orderNumber(summary.tillCode, summary.orderSeq),
    total: summary.total,
    tendered: money(paid?.tendered ?? summary.total),
    changeGiven: money(paid?.changeGiven ?? 0),
  };
}

/**
 * Holds the cart above the login screen, so it survives a lock, and saves the sale (spec 0009, *Selling*). The sale's
 * IDs are made on the first Pay and kept with the cart: however often Pay is pressed, there is one sale.
 */
export function SaleProvider({ children }: { children: ReactNode }) {
  const { status } = useSyncStatus();
  const { person, lock } = useTillStaff();
  const host = useModuleHost();
  const applied = useAppliedModules();
  const { afterSale, forgetSale, receipt, drawer } = useReceiptPrinter();
  const ready = status?.state === 'active' && status.ready;
  const items = useLiveCommand(sellableItems, CATALOG_CHANGED, ready);

  const [cart, setCart] = useState<Cart>(EMPTY_CART);
  const [owner, setOwner] = useState<TillStaff | null>(null);
  const [saleState, setSaleState] = useState<SaleState>('free');
  const [saleError, setSaleError] = useState<string>();
  const [finished, setFinished] = useState<FinishedSale>();
  const ids = useRef<SaleIds | null>(null);
  /** True from Pay until the outcome is known. Set at once, unlike state, so a double press can't pass. */
  const busy = useRef(false);
  /** Why saving failed, shown if the sale turns out not to be saved. */
  const failure = useRef<unknown>(null);

  const branchId = status?.till?.branchId;
  const module = applied?.state.primary ?? undefined;
  const context = useMemo<SaleContext | null>(
    () =>
      applied && module !== undefined && branchId !== undefined
        ? { modules: definitions, state: applied.state, module, branchId }
        : null,
    [applied, module, branchId],
  );
  const priced = useMemo(() => (context ? priceCart(context, cart) : null), [context, cart]);

  // A module change waits until the sale is over (spec 0004, AC-12).
  const isOpen = cart.lines.length > 0;
  useEffect(() => {
    host.setOrderOpen(isOpen);
  }, [host, isOpen]);

  const changeCart = useCallback((next: Cart, by: TillStaff | null) => {
    if (busy.current) return;
    ids.current = null;
    setSaleError(undefined);
    setCart(next);
    setOwner((now) => (next.lines.length === 0 ? null : (now ?? by)));
  }, []);
  const clear = useCallback(() => changeCart(EMPTY_CART, null), [changeCart]);

  const settle = useCallback(
    (sold: FinishedSale | null) => {
      busy.current = false;
      setSaleState('free');
      if (sold) {
        // Only now, with the sale saved for sure: nothing about paper can hold it up (spec 0010, AC-9).
        if (ids.current) afterSale(ids.current.orderId);
        clear();
        setFinished(sold);
        return;
      }
      const { code } = toCommandError(failure.current).body;
      // The core knows better who is logged in. The cart waits behind the login screen.
      if (code === 'not_logged_in' || code === 'seller_mismatch') lock();
      else setSaleError(commandMessage(failure.current));
    },
    [clear, lock, afterSale],
  );

  /** Asks the till core whether the sale is there. Settles it, or leaves it `checking`. */
  const ask = useCallback(async () => {
    const sale = ids.current;
    if (!sale) return;
    try {
      const order = await callCommand('get_order', { orderId: sale.orderId });
      if (busy.current && ids.current === sale) settle(finishedFrom(order, sale));
    } catch (reason) {
      if (!busy.current || ids.current !== sale) return;
      if (toCommandError(reason).body.code === 'order_missing') settle(null);
      else setSaleState('checking');
    }
  }, [settle]);

  // Asks again every two seconds, and at once when someone logs in.
  const personId = person?.userId;
  useEffect(() => {
    if (saleState !== 'checking') return undefined;
    void ask();
    const timer = setInterval(() => void ask(), ASK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [saleState, ask, personId]);

  const sell = useCallback(
    async (tendered: Money) => {
      if (busy.current || !context || !priced || !person) return;
      busy.current = true;
      setSaleError(undefined);
      const sale = (ids.current ??= newSaleIds());
      let args;
      try {
        args = cashSale({ context, staff: person, cart, ids: sale, tendered });
      } catch (reason) {
        busy.current = false;
        if (!(reason instanceof SaleRefused)) throw reason;
        setSaleError(reason.message);
        return;
      }
      setSaleState('saving');
      try {
        const saved = await callCommand('commit_order', args);
        settle({
          orderNumber: orderNumber(saved.tillCode, saved.orderSeq),
          total: priced.total,
          tendered,
          changeGiven: changeFor(priced.total, tendered) ?? money(0),
        });
      } catch (reason) {
        failure.current = reason;
        await ask();
      }
    },
    [context, priced, person, cart, settle, ask],
  );

  const sellable = items.data?.items;
  const screen = useMemo<TillScreenProps | null>(
    () =>
      sellable && priced
        ? {
            items: sellable,
            cart,
            priced,
            onCartChange: (next) => changeCart(next, person),
            saleState,
            ...(saleError === undefined ? {} : { saleError }),
            sell: (tendered) => void sell(tendered),
            ...(finished ? { finished } : {}),
            ...(finished && receipt ? { receipt } : {}),
            ...(finished && drawer ? { drawer } : {}),
            onNewSale: () => {
              forgetSale();
              setFinished(undefined);
            },
          }
        : null,
    [sellable, cart, priced, changeCart, person, saleState, saleError, sell, finished, receipt, drawer, forgetSale],
  );
  const value = useMemo<SaleValue>(
    () => ({
      screen,
      itemsError: items.error,
      reloadItems: items.reload,
      owner,
      isSettled: saleState === 'free',
      clear,
    }),
    [screen, items.error, items.reload, owner, saleState, clear],
  );
  return <SaleValueContext.Provider value={value}>{children}</SaleValueContext.Provider>;
}
