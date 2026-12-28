import { corePermissions } from '@stackpos/core';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { getOrder } from '../../../orders/orders-api';
import { OrderPage } from '../../../orders/OrderPage';
import { unreachable } from '../../../server/answer';

export const Route = createFileRoute('/_app/orders/$orderId')({
  staticData: { permission: corePermissions.ordersView },
  loader: ({ params }) => getOrder({ data: { id: params.orderId } }).catch(unreachable),
  head: ({ loaderData }) => ({
    meta: [{ title: `${loaderData?.ok ? `Order ${loaderData.data.number}` : 'Order'} · Stackpos` }],
  }),
  component: OrderRoute,
});

function OrderRoute() {
  const router = useRouter();
  return <OrderPage answer={Route.useLoaderData()} retry={() => router.invalidate()} />;
}
