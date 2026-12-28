import type { SyncStatus } from '@stackpos/core';
import { AlertDialog, Banner, Button, Heading, HStack, Spinner, Text, VStack } from '@stackpos/ui';
import { LoginScreen } from '../login/LoginScreen.js';
import { useTillStaff } from '../login/TillStaffProvider.js';
import { useIdleLock } from '../login/use-idle-lock.js';
import { PrimaryModuleScreen } from '../module-host/ModuleHostProvider.js';
import { StatusBar } from '../sync-status/StatusBar.js';
import { useSale } from './SaleProvider.js';

/** The first download is still coming: there is nothing to sell yet. */
function Downloading({ status }: { status: SyncStatus }) {
  return (
    <VStack gap={4} className="mx-auto w-full max-w-prose flex-1 justify-center p-6">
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

/** Someone logged in while another person's cart was still here (spec 0009, AC-16). */
function SomeoneElsesSale({ owner, onClear, onKeep }: { owner: string; onClear: () => void; onKeep: () => void }) {
  return (
    <div className="flex-1">
      <Heading level={1} className="sr-only">
        Unfinished sale
      </Heading>
      <AlertDialog
        isOpen
        onOpenChange={onKeep}
        title={`${owner} has an unfinished sale`}
        description="Clear it to start your own, or keep it and go back to the login screen. A cleared sale can't be brought back."
        cancelLabel="Keep it"
        actionLabel="Clear it"
        onAction={onClear}
      />
    </div>
  );
}

function Selling() {
  const { screen, itemsError, reloadItems } = useSale();
  return (
    <>
      <Heading level={1} className="sr-only">
        Sell
      </Heading>
      {itemsError && (
        <Banner
          container="section"
          status="error"
          title={itemsError}
          endContent={<Button label="Try again" onClick={reloadItems} />}
        />
      )}
      {(screen ?? !itemsError) && <PrimaryModuleScreen screen={screen} />}
    </>
  );
}

/** A paired till: locked until someone enters their PIN, then the main module's selling screen. */
export function SellingScreen({ status, onPairAgain }: { status: SyncStatus; onPairAgain: () => void }) {
  const { person, lock } = useTillStaff();
  const { owner, isSettled, clear } = useSale();
  useIdleLock(person !== null, lock);
  const someoneElses = person && owner && isSettled && owner.userId !== person.userId;
  return (
    <div className="flex h-screen flex-col bg-body text-primary">
      <StatusBar status={status} onPairAgain={onPairAgain} {...(person ? { person: person.name, onLock: lock } : {})} />
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {!status.ready ? (
          <Downloading status={status} />
        ) : !person ? (
          <LoginScreen {...(owner ? { unfinished: owner.name } : {})} />
        ) : someoneElses ? (
          <SomeoneElsesSale owner={owner.name} onClear={clear} onKeep={lock} />
        ) : (
          <Selling />
        )}
      </main>
    </div>
  );
}
