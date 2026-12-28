import type { OrderListItem } from '@stackpos/core';
import { Banner, Button, EmptyState, HStack, VStack } from '@stackpos/ui';
import { PageHeader } from '../shared/PageHeader';
import { usePagedList, type LoadPage, type Page } from '../shared/use-paged-list';
import { useRefresh } from '../shared/use-refresh';
import { OrderRows } from './OrderRows';

/** A synced sale shows within this long (spec 0009, AC-22). */
export const ORDERS_REFRESH_MS = 15_000;

/** `/orders`: every sale, newest first (spec 0009, AC-22). */
export function OrdersPage({
  first,
  load,
  retry,
  refreshMs = ORDERS_REFRESH_MS,
}: {
  first: Page<OrderListItem> | null;
  load: LoadPage<OrderListItem>;
  retry: () => Promise<void>;
  refreshMs?: number;
}) {
  return (
    <VStack gap={5} padding={6} className="w-full max-w-7xl">
      <PageHeader
        title="Orders"
        about="Every sale your tills have sent, newest first. A sale made offline shows once its till syncs."
      />
      {first ? (
        <OrderList first={first} load={load} refreshMs={refreshMs} />
      ) : (
        <Banner
          status="error"
          title="The orders could not be loaded"
          description="The server did not answer. No sale is lost: the tills keep them until they can send them."
          endContent={<Button label="Try again" clickAction={retry} />}
        />
      )}
    </VStack>
  );
}

function OrderList({
  first,
  load,
  refreshMs,
}: {
  first: Page<OrderListItem>;
  load: LoadPage<OrderListItem>;
  refreshMs: number;
}) {
  const list = usePagedList(first, load);
  // Past the first page, new orders would push the rows someone is reading, so only coming back refreshes.
  useRefresh(list.refresh, list.isFirstPageOnly ? refreshMs : null);
  return (
    <>
      {list.failed && <Banner status="warning" title="The server did not answer, so this list may be out of date" />}
      {list.items.length === 0 ? (
        <EmptyState
          title="No sales yet"
          headingLevel={2}
          description="The first sale shows here a few seconds after its till sends it."
        />
      ) : (
        <OrderRows label="Orders" orders={list.items} />
      )}
      {list.hasMore && (
        <HStack justify="center">
          <Button label="Load more" isLoading={list.isLoadingMore} onClick={() => void list.more()} />
        </HStack>
      )}
    </>
  );
}
