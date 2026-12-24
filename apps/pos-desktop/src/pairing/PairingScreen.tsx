import type { SyncStatus } from '@stackpos/core';
import { Button, Heading, VStack } from '@stackpos/ui';
import { PairingForm } from './PairingForm.js';
import { SplitScreen } from './SplitScreen.js';

/** Shown until this computer is a till, and when the server forgot it (spec 0008, AC-2, AC-23). */
export function PairingScreen({ status, onCancel }: { status: SyncStatus; onCancel?: () => void }) {
  const again = status.till !== undefined;
  return (
    <SplitScreen
      title={again ? 'Pair this till again' : 'Set up this till'}
      intro={
        again
          ? 'The server no longer knows this till. Pair it again to carry on. Sales that were not sent yet are kept, and sent afterwards.'
          : 'Connect this computer to your business. It then keeps selling even when the network is down.'
      }
      aside={
        <ol className="m-0 flex list-decimal flex-col gap-2 ps-6">
          <li>On the dashboard, open Settings, then Tills.</li>
          <li>Add a till, or make a new code for one that is there.</li>
          <li>Type the server address and the code here within 15 minutes.</li>
        </ol>
      }
    >
      <VStack gap={4}>
        <Heading level={2}>Enter your pairing code</Heading>
        <PairingForm
          {...(status.till ? { serverUrl: status.till.serverUrl } : {})}
          {...(onCancel ? { onPaired: onCancel } : {})}
        />
        {onCancel && <Button label="Go back to selling" variant="ghost" onClick={onCancel} />}
      </VStack>
    </SplitScreen>
  );
}
