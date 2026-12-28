import { corePermissions, type GettingStarted, type OrderListItem } from '@stackpos/core';
import { Banner, Button, EmptyState, Heading, Link, StatusChip, Text, VStack } from '@stackpos/ui';
import { OrderRows } from '../orders/OrderRows';
import { PageHeader } from '../shared/PageHeader';
import { RouterLink } from '../shared/RouterLink';
import { useRefresh } from '../shared/use-refresh';

const STEPS: readonly {
  readonly key: keyof GettingStarted;
  readonly title: string;
  readonly about: string;
  readonly to: string;
  readonly action: string;
  readonly permission: string;
}[] = [
  {
    key: 'product',
    title: 'Add a product',
    about: 'Give the first thing you sell a name and a price.',
    to: '/products',
    action: 'Go to products',
    permission: corePermissions.catalogManage,
  },
  {
    key: 'cashier',
    title: 'Add a cashier',
    about: 'Each person who sells gets their own PIN, so every sale has a name.',
    to: '/staff',
    action: 'Go to staff',
    permission: corePermissions.staffManage,
  },
  {
    key: 'till',
    title: 'Pair a till',
    about: 'Add a till here, then type its code on the computer you sell from.',
    to: '/settings/tills',
    action: 'Go to tills',
    permission: corePermissions.tillsManage,
  },
  {
    key: 'sale',
    title: 'Make a sale',
    about: 'Log in on the till with a PIN and sell something. It shows here a few seconds later.',
    to: '/orders',
    action: 'Go to orders',
    permission: corePermissions.ordersView,
  },
];

export const HOME_REFRESH_MS = 15_000;

export interface HomeData {
  readonly steps: GettingStarted;
  /** Null when they could not be read, or this person may not see them. */
  readonly orders: readonly OrderListItem[] | null;
}

/** `/`: the first four steps, and the latest orders once they are done (spec 0009, AC-23). */
export function HomePage({
  data,
  name,
  permissions,
  refresh,
}: {
  data: HomeData | null;
  name: string;
  permissions: readonly string[];
  refresh: () => Promise<void>;
}) {
  useRefresh(refresh, HOME_REFRESH_MS);
  const isReady = data !== null && STEPS.every(({ key }) => data.steps[key]);
  return (
    <VStack gap={6} padding={6} className="w-full max-w-7xl">
      <PageHeader
        title={`Welcome, ${name}`}
        about={isReady ? 'What your tills sold last.' : 'Four steps, and your shop makes its first sale.'}
      />
      {data === null ? (
        <Banner
          status="error"
          title="This page could not be loaded"
          description="The server did not answer. Your tills keep selling."
          endContent={<Button label="Try again" clickAction={refresh} />}
        />
      ) : isReady ? (
        <LatestOrders orders={data.orders} maySee={permissions.includes(corePermissions.ordersView)} />
      ) : (
        <Steps steps={data.steps} permissions={permissions} />
      )}
    </VStack>
  );
}

function Steps({ steps, permissions }: { steps: GettingStarted; permissions: readonly string[] }) {
  const next = STEPS.find(({ key }) => !steps[key])?.key;
  return (
    <VStack as="section" aria-labelledby="steps-heading" gap={3} className="max-w-3xl">
      <Heading level={2} id="steps-heading">
        Getting started
      </Heading>
      <Text color="secondary">
        {STEPS.filter(({ key }) => steps[key]).length} of {STEPS.length} done
      </Text>
      <ol className="m-0 list-none divide-y divide-border rounded-lg border border-border bg-card p-0">
        {STEPS.map(({ key, title, about, to, action, permission }, index) => (
          <li key={key} className="flex flex-wrap items-center justify-between gap-4 p-5">
            <VStack gap={1} className="min-w-0 flex-1 basis-72">
              <Heading level={3}>
                {index + 1}. {title}
              </Heading>
              <Text color="secondary">{about}</Text>
            </VStack>
            {steps[key] ? (
              <StatusChip status="success" label="Done" />
            ) : (
              permissions.includes(permission) && (
                <Button label={action} href={to} as={RouterLink} variant={key === next ? 'primary' : 'secondary'} />
              )
            )}
          </li>
        ))}
      </ol>
    </VStack>
  );
}

function LatestOrders({ orders, maySee }: { orders: readonly OrderListItem[] | null; maySee: boolean }) {
  if (!maySee) return <EmptyState title="Your shop is set up" headingLevel={2} />;
  return (
    <VStack as="section" aria-labelledby="latest-heading" gap={3}>
      <Heading level={2} id="latest-heading">
        Latest orders
      </Heading>
      {orders === null ? (
        <Banner status="error" title="The latest orders could not be loaded" />
      ) : (
        <OrderRows label="Latest orders" orders={orders} />
      )}
      <Link as={RouterLink} href="/orders">
        All orders
      </Link>
    </VStack>
  );
}
