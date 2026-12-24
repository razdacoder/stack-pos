import { Banner, Button, Heading, Text, VStack } from '@stackpos/ui';
import { useState } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { useSyncStatus } from '../sync-status/SyncStatusProvider.js';
import { SplitScreen } from './SplitScreen.js';

/** The computer's password store can't be asked right now. Nothing is lost, so this only offers another try. */
export function KeychainScreen() {
  const { actions } = useSyncStatus();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      const next = await actions.syncNow();
      if (next.state === 'keychain_unavailable') setError("It still doesn't answer.");
    } catch (reason) {
      setError(commandMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SplitScreen
      title="Unlock this computer's password store"
      intro="The key to this till's data is kept in the computer's password store, and it did not answer. Your sales are safe."
    >
      <VStack gap={4}>
        <Heading level={2}>What to do</Heading>
        <ol className="m-0 flex list-decimal flex-col gap-2 ps-6">
          <li>Unlock the password store if the computer asks for it.</li>
          <li>Still stuck? Sign out of the computer and in again.</li>
        </ol>
        {error && <Banner status="warning" title={error} />}
        <Button label="Try again" variant="primary" size="lg" isLoading={busy} onClick={() => void retry()} />
        <Text as="p" size="sm" color="secondary">
          On Linux this is the keyring, on Windows the Credential Manager, on a Mac the Keychain.
        </Text>
      </VStack>
    </SplitScreen>
  );
}
