import type { SyncStatus } from '@stackpos/core';
import { AlertDialog, Banner, Button, Heading, Text, useBranding, VStack } from '@stackpos/ui';
import { useState } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { countSales } from '../sync-status/sync-view.js';
import { useSyncStatus } from '../sync-status/SyncStatusProvider.js';
import { SplitScreen } from './SplitScreen.js';

/** How many sales the unreadable file may hold, in words. */
function lostText(status: SyncStatus, locale: string): string {
  if (status.lostUnsentSales === undefined) return 'We could not tell whether it still held sales that were not sent.';
  if (status.lostUnsentSales === 0) return 'Every sale had been sent when it was last used, so none should be missing.';
  const sales = countSales(status.lostUnsentSales, locale);
  return `${sales} had not been sent when it was last used. Write that number down and tell a manager.`;
}

/** The local store is damaged or its key is gone. Nothing is replaced until someone confirms (spec 0008, AC-24). */
export function LostDataScreen({ status }: { status: SyncStatus }) {
  const { actions } = useSyncStatus();
  const { locale } = useBranding();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function reset() {
    setBusy(true);
    setError(null);
    try {
      await actions.resetStore();
    } catch (reason) {
      setError(commandMessage(reason));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  return (
    <SplitScreen
      title="This till's data can't be read"
      intro="The file with this till's sales is damaged, or its key is missing from this computer."
      aside={
        <Text as="p" size="lg" weight="semibold">
          {status.lostTillCode && `Till ${status.lostTillCode}. `}
          {lostText(status, locale)}
        </Text>
      }
    >
      <VStack gap={4}>
        <Heading level={2}>Start again on this computer</Heading>
        <Text as="p">
          The old file is kept under a new name, in case someone can recover it. This computer then needs a new pairing
          code.
        </Text>
        {error && <Banner status="error" title={error} />}
        <Button label="Keep the old file and start again" variant="primary" size="lg" onClick={() => setAsking(true)} />
      </VStack>
      <AlertDialog
        isOpen={asking}
        onOpenChange={setAsking}
        title="Start again without the old data?"
        description={`${lostText(status, locale)} The old file is kept on this computer, but this till will not use it again.`}
        actionLabel="Start again"
        isActionLoading={busy}
        onAction={() => void reset()}
      />
    </SplitScreen>
  );
}
