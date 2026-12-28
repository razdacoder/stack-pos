import { corePermissions } from '@stackpos/core';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useCallback } from 'react';
import { getSteps } from '../../home/home-api';
import { HomePage, type HomeData } from '../../home/HomePage';
import { getOrders } from '../../orders/orders-api';

const LATEST = 5;

export const Route = createFileRoute('/_app/')({
  head: () => ({ meta: [{ title: 'Home · Stackpos' }] }),
  loader: async ({ context }): Promise<HomeData | null> => {
    const maySee = context.user.permissions.includes(corePermissions.ordersView);
    const steps = await getSteps().catch(() => null);
    if (!steps) return null;
    const page = maySee && steps.sale ? await getOrders({ data: {} }).catch(() => null) : null;
    return { steps, orders: page && page.items.slice(0, LATEST) };
  },
  component: HomeRoute,
});

function HomeRoute() {
  const router = useRouter();
  const { user } = Route.useRouteContext();
  const refresh = useCallback(() => router.invalidate(), [router]);
  return <HomePage data={Route.useLoaderData()} name={user.name} permissions={user.permissions} refresh={refresh} />;
}
