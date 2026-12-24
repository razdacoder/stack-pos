import type { SyncStatus } from '@stackpos/core';
import { Button, Divider, Heading, Text, useBranding, VStack } from '@stackpos/ui';
import { useState } from 'react';
import { StatusBar } from '../sync-status/StatusBar.js';
import { countSales } from '../sync-status/sync-view.js';
import { PairingForm } from './PairingForm.js';

/** A till the owner switched off. It can send what is left, or be paired again (spec 0008, AC-22, AC-23). */
export function LockedScreen({ status }: { status: SyncStatus }) {
  const { locale } = useBranding();
  const [pairing, setPairing] = useState(false);
  const waiting = status.unsentSales > 0;
  return (
    <div className="flex min-h-screen flex-col bg-body text-primary">
      <StatusBar status={status} />
      <main className="mx-auto grid w-full max-w-5xl flex-1 content-center gap-8 p-8 lg:grid-cols-2">
        <VStack gap={3}>
          <Heading level={1}>This till was switched off</Heading>
          <Text as="p" size="lg" color="secondary">
            Someone switched it off on the dashboard, so it can&apos;t sell any more. Its products, staff and old sales
            were removed from this computer.
          </Text>
          {waiting && (
            <Text as="p" size="lg" weight="semibold">
              {countSales(status.unsentSales, locale)} still {status.unsentSales === 1 ? 'has' : 'have'} to be sent.
              Keep this computer safe until then.
            </Text>
          )}
        </VStack>
        <VStack gap={4} className="rounded-lg border border-border bg-card p-6">
          {waiting && (
            <>
              <Heading level={2}>Send the last sales</Heading>
              <Text as="p" color="secondary">
                An owner can allow a final upload for 24 hours: on the dashboard, open Settings, then Tills, and pick
                Allow final upload. This till then sends them by itself.
              </Text>
              <Divider />
            </>
          )}
          <Heading level={2}>Use this computer again</Heading>
          <Text as="p" color="secondary">
            Add a new till on the dashboard, then type its code here.{' '}
            {waiting && 'The unsent sales are kept, and sent once it is paired.'}
          </Text>
          {pairing ? (
            <PairingForm {...(status.till ? { serverUrl: status.till.serverUrl } : {})} />
          ) : (
            <Button label="Pair this till again" variant="primary" size="lg" onClick={() => setPairing(true)} />
          )}
        </VStack>
      </main>
    </div>
  );
}
