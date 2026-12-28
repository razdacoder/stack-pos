import { formatPairingCode, normalizePairingCode, PAIRING_CODE_LENGTH } from '@stackpos/core';
import { Banner, Button, TextInput, VStack } from '@stackpos/ui';
import { useState, type SubmitEvent } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { toCommandError } from '../lib/commands.js';
import { useSyncStatus } from '../sync-status/SyncStatusProvider.js';

interface Problem {
  readonly field: 'address' | 'code' | 'form';
  readonly message: string;
}

const FIELD_OF: Readonly<Record<string, Problem['field']>> = {
  address_invalid: 'address',
  address_needs_https: 'address',
  server_unreachable: 'address',
  pairing_code_invalid: 'code',
};

/** The server address and the pairing code (spec 0008, AC-2). What was typed stays after a failure. */
export function PairingForm({ serverUrl = '', onPaired }: { serverUrl?: string; onPaired?: () => void }) {
  const { actions } = useSyncStatus();
  const [address, setAddress] = useState(serverUrl);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  async function pair(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (address.trim() === '') {
      setProblem({ field: 'address', message: 'Enter the address of your Stackpos server.' });
      return;
    }
    const plain = normalizePairingCode(code);
    if (plain === undefined) {
      const message = `A pairing code has ${PAIRING_CODE_LENGTH} letters and numbers, like K7QP-3WMX.`;
      setProblem({ field: 'code', message });
      return;
    }
    setCode(formatPairingCode(plain));
    setBusy(true);
    setProblem(null);
    try {
      await actions.pair(address, plain);
      onPaired?.();
    } catch (reason) {
      setProblem({
        field: FIELD_OF[toCommandError(reason).body.code] ?? 'form',
        message: commandMessage(reason),
      });
    } finally {
      setBusy(false);
    }
  }

  const statusOf = (field: Problem['field']) =>
    problem?.field === field ? { status: { type: 'error' as const, message: problem.message } } : {};

  return (
    <form onSubmit={(event) => void pair(event)} noValidate aria-label="Pair this till">
      <VStack gap={4}>
        {problem?.field === 'form' && <Banner status="error" title={problem.message} />}
        <TextInput
          label="Server address"
          description="The address you open the dashboard with, like shop.example.com"
          value={address}
          onChange={setAddress}
          inputMode="url"
          autoCapitalize="none"
          autoComplete="off"
          hasSpellCheck={false}
          isRequired
          {...statusOf('address')}
        />
        <TextInput
          label="Pairing code"
          description="8 letters and numbers. Capitals and the dash don't matter."
          value={code}
          onChange={setCode}
          autoCapitalize="characters"
          autoComplete="off"
          hasSpellCheck={false}
          isRequired
          {...statusOf('code')}
        />
        <Button
          label={busy ? 'Pairing…' : 'Pair this till'}
          type="submit"
          variant="primary"
          size="lg"
          isLoading={busy}
        />
      </VStack>
    </form>
  );
}
