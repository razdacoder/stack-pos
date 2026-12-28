import type { SyncStatus } from '@stackpos/core';
import { Banner, Heading, HStack, Spinner, Text, VStack } from '@stackpos/ui';
import { lazy, Suspense } from 'react';
import { ModuleScreens } from './module-host/ModuleHostProvider.js';
import { StatusBar } from './sync-status/StatusBar.js';

// Left out of a real build: the condition is a constant there, so the import is never bundled. The end to end build
// sets VITE_TEST_SALE_PANEL to drive it.
const TestSalePanel =
  import.meta.env.DEV || import.meta.env.VITE_TEST_SALE_PANEL === '1'
    ? lazy(() => import('./dev/TestSalePanel.js').then((module) => ({ default: module.TestSalePanel })))
    : null;

/** The first download is still coming: there is nothing to sell yet. */
function Downloading({ status }: { status: SyncStatus }) {
  return (
    <VStack gap={4} className="mx-auto w-full max-w-prose flex-1 justify-center">
      <Heading level={1}>Getting your products</Heading>
      <HStack gap={3} align="center">
        <Spinner aria-label="Downloading" />
        <Text as="p" size="lg" color="secondary">
          Prices, staff and settings are on their way. This takes about a minute.
        </Text>
      </HStack>
      {!status.online && status.lastError && (
        <Banner
          status="warning"
          title="The server can't be reached"
          description="The till keeps trying. Check the network, or change the server address in the sync details."
        />
      )}
    </VStack>
  );
}

/** A paired till. The selling screens arrive with feature 10; until then it shows each module's home. */
export function SellingScreen({ status, onPairAgain }: { status: SyncStatus; onPairAgain: () => void }) {
  return (
    <div className="flex min-h-screen flex-col bg-body text-primary">
      <StatusBar status={status} onPairAgain={onPairAgain} />
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 p-6">
        {status.ready ? (
          <>
            <Heading level={1}>{status.till?.name ?? 'Till'}</Heading>
            {TestSalePanel && (
              <Suspense fallback={<Spinner aria-label="Loading the test sale" />}>
                <TestSalePanel status={status} />
              </Suspense>
            )}
            <ModuleScreens />
          </>
        ) : (
          <Downloading status={status} />
        )}
      </main>
    </div>
  );
}
