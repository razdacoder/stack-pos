import { listen } from '@tauri-apps/api/event';
import {
  orderNumber,
  type PricedOrder,
  type SellableItem,
  type SyncStatus,
  type TillOrderSummary,
  type TillStaff,
} from '@stackpos/core';
import {
  Banner,
  Button,
  EmptyState,
  Heading,
  HStack,
  MoneyText,
  Selector,
  StatusChip,
  Text,
  TextInput,
  VStack,
} from '@stackpos/ui';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { callCommand } from '../lib/commands.js';
import { useModuleHost } from '../module-host/ModuleHostProvider.js';
import { tillModules } from '../modules/registry.js';
import { cashSale, priceCart, TestSaleRefused, type CartLine } from './test-sale.js';

const SHOWN_ITEMS = 12;
const SHOWN_ORDERS = 8;
const definitions = Object.values(tillModules).map((entry) => entry.definition);

interface Counter {
  readonly items: readonly SellableItem[];
  readonly staff: readonly TillStaff[];
  readonly orders: readonly TillOrderSummary[];
}

function add(cart: readonly CartLine[], item: SellableItem): CartLine[] {
  return cart.some((line) => line.item.variantId === item.variantId)
    ? cart.map((line) => (line.item.variantId === item.variantId ? { ...line, quantity: line.quantity + 1 } : line))
    : [...cart, { item, quantity: 1 }];
}

/**
 * DEVELOPER ONLY, until feature 10 builds the selling screen: sells real products for cash through `commit_order`, so
 * a sale can be proved offline (spec 0008, *Scope*).
 */
export function TestSalePanel({ status }: { status: SyncStatus }) {
  const host = useModuleHost();
  const applied = useSyncExternalStore(
    useCallback((listener) => host.subscribe(listener), [host]),
    () => host.current(),
  );
  const [counter, setCounter] = useState<Counter | null>(null);
  const [cart, setCart] = useState<readonly CartLine[]>([]);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [{ items }, { staff }, { orders }] = await Promise.all([
      callCommand('sellable_items'),
      callCommand('list_staff'),
      callCommand('list_orders', { limit: SHOWN_ORDERS }),
    ]);
    setCounter({ items, staff, orders });
  }, []);

  useEffect(() => {
    const refresh = () => {
      load().catch((reason: unknown) => setError(commandMessage(reason)));
    };
    refresh();
    const unlisten = listen('orders_changed', refresh).catch(() => () => undefined);
    return () => {
      void unlisten.then((stop) => stop());
    };
    // A pull can bring new prices and staff.
  }, [load, status.lastPullAt]);

  // An open cart holds back a module change, as the real selling screen will (spec 0008, AC-20).
  useEffect(() => {
    host.setOrderOpen(cart.length > 0);
    return () => host.setOrderOpen(false);
  }, [host, cart.length]);

  const module = applied?.enabled[0];
  const branchId = status.till?.branchId;
  const base =
    applied && module !== undefined && branchId !== undefined
      ? { modules: definitions, state: applied.state, module, branchId, cart }
      : null;
  const staff = counter?.staff.find((person) => person.userId === staffId) ?? counter?.staff[0];
  const shown = useMemo(() => {
    const words = filter.trim().toLowerCase();
    const items = counter?.items ?? [];
    return (words ? items.filter((item) => item.productName.toLowerCase().includes(words)) : items).slice(
      0,
      SHOWN_ITEMS,
    );
  }, [counter, filter]);

  let priced: PricedOrder | null = null;
  let refusal: string | null = null;
  if (base && cart.length > 0) {
    try {
      priced = priceCart(base);
    } catch (reason) {
      refusal = reason instanceof Error ? reason.message : String(reason);
    }
  }

  async function sell() {
    if (!base || !staff || busy) return;
    setBusy(true);
    setError(null);
    try {
      await callCommand('commit_order', cashSale({ ...base, staff }));
      setCart([]);
      await load();
    } catch (reason) {
      setError(reason instanceof TestSaleRefused ? reason.message : commandMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="test-sale-title" className="rounded-lg border border-border bg-card p-6">
      <VStack gap={4}>
        <HStack gap={3} align="center" justify="between" wrap="wrap">
          <Heading level={2} id="test-sale-title">
            Test sale
          </Heading>
          <StatusChip status="neutral" label="Developers only" />
        </HStack>
        {(error ?? refusal) && <Banner status="error" title={error ?? refusal} />}
        {counter?.items.length === 0 && (
          <EmptyState
            title="Nothing to sell yet"
            description="Add products on the dashboard. They arrive by themselves."
          />
        )}
        {counter && counter.items.length > 0 && (
          <div className="grid gap-6 lg:grid-cols-2">
            <VStack gap={3}>
              <TextInput label="Find a product" type="search" value={filter} onChange={setFilter} hasClear />
              <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2" aria-label="Products">
                {shown.map((item) => (
                  <li key={item.variantId}>
                    <Button
                      label={`Add ${item.productName}${item.variantName ? `, ${item.variantName}` : ''}`}
                      width="100%"
                      onClick={() => setCart((now) => add(now, item))}
                      endContent={<MoneyText amount={item.unitPrice} />}
                    >
                      {item.productName}
                    </Button>
                  </li>
                ))}
              </ul>
              {shown.length === 0 && <Text color="secondary">No product has that name.</Text>}
            </VStack>
            <VStack gap={3}>
              <Selector
                label="Sold by"
                value={staff?.userId ?? ''}
                onChange={setStaffId}
                options={counter.staff.map((person) => ({ value: person.userId, label: person.name }))}
              />
              <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Cart">
                {cart.map(({ item, quantity }, index) => (
                  <li key={item.variantId} className="flex justify-between gap-3">
                    <Text>
                      {quantity} × {item.productName}
                    </Text>
                    <MoneyText amount={priced?.lines[index]?.lineTotal ?? 0} />
                  </li>
                ))}
              </ul>
              {cart.length === 0 && <Text color="secondary">Pick a product to start a sale.</Text>}
              <HStack gap={3} align="center" justify="between">
                <Text weight="semibold">Total</Text>
                <MoneyText amount={priced?.total ?? 0} weight="semibold" size="lg" />
              </HStack>
              <HStack gap={2}>
                <Button label="Clear" isDisabled={cart.length === 0} onClick={() => setCart([])} />
                <Button
                  label="Sell for cash"
                  variant="primary"
                  isDisabled={cart.length === 0 || !base || !staff}
                  isLoading={busy}
                  onClick={() => void sell()}
                />
              </HStack>
            </VStack>
          </div>
        )}
        {counter && counter.orders.length > 0 && (
          <VStack gap={2}>
            <Heading level={3}>Latest orders</Heading>
            <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Latest orders">
              {counter.orders.map((order) => (
                <li key={order.orderId} className="flex flex-wrap items-center justify-between gap-3">
                  <Text>
                    {orderNumber(order.tillCode, order.orderSeq)}, {order.status}
                  </Text>
                  <HStack gap={3} align="center">
                    <MoneyText amount={order.total} />
                    <StatusChip
                      status={order.unsent ? 'warning' : 'success'}
                      label={order.unsent ? 'Not sent' : 'Sent'}
                    />
                  </HStack>
                </li>
              ))}
            </ul>
          </VStack>
        )}
      </VStack>
    </section>
  );
}
