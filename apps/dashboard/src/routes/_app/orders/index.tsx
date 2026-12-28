import { corePermissions } from '@stackpos/core';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { useReading } from '../../../auth/use-checked';
import { getOrders } from '../../../orders/orders-api';
import { OrdersPage } from '../../../orders/OrdersPage';

export const Route = createFileRoute('/_app/orders/')({
  staticData: { permission: corePermissions.ordersView },
  head: () => ({ meta: [{ title: 'Orders · Stackpos' }] }),
  loader: () => getOrders({ data: {} }).catch(() => null),
  component: OrdersRoute,
});

function OrdersRoute() {
  const router = useRouter();
  const reading = useReading();
  const load = useCallback((cursor?: string) => reading(getOrders({ data: { cursor } })), [reading]);
  return <OrdersPage first={Route.useLoaderData()} load={load} retry={() => router.invalidate()} />;
}
