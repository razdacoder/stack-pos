import { Button, HStack, TextInput, VStack } from '@stackpos/ui';
import { useState, type SubmitEvent } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { useSyncStatus } from './SyncStatusProvider.js';

/** Points a paired till at another address of its server (spec 0008, AC-3). */
export function ServerAddressForm({ current, onDone }: { current: string; onDone: () => void }) {
  const { actions } = useSyncStatus();
  const [address, setAddress] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await actions.setServerAddress(address);
      onDone();
    } catch (reason) {
      setError(commandMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} noValidate>
      <VStack gap={3}>
        <TextInput
          label="Server address"
          description="Another address of the same server. The till checks it before it switches."
          value={address}
          onChange={setAddress}
          inputMode="url"
          autoCapitalize="none"
          hasSpellCheck={false}
          hasAutoFocus
          {...(error ? { status: { type: 'error' as const, message: error } } : {})}
        />
        <HStack gap={2} justify="end">
          <Button label="Cancel" onClick={onDone} />
          <Button label="Save address" type="submit" variant="primary" isLoading={busy} />
        </HStack>
      </VStack>
    </form>
  );
}
