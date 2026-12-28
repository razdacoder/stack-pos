import type { SyncStatus } from '@stackpos/core';
import { Banner, Button, Dialog, DialogHeader, Divider, HStack, Text, useBranding, VStack } from '@stackpos/ui';
import { useState, type ReactNode } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { ServerAddressForm } from './ServerAddressForm.js';
import { countSales, describeSpan, formatMoment } from './sync-view.js';
import { useSyncStatus } from './SyncStatusProvider.js';

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <dt className="text-secondary">{label}</dt>
      <dd className="min-w-0 break-words text-end font-medium">{children}</dd>
    </div>
  );
}

function clockText(driftMs: number | undefined, locale: string): string {
  if (driftMs === undefined) return 'Not checked yet';
  if (Math.abs(driftMs) < 60_000) return 'Right';
  return `${describeSpan(driftMs, locale)} ${driftMs > 0 ? 'ahead' : 'behind'}`;
}

/** Everything the till knows about its own syncing, and a way to try now (spec 0008, AC-25). */
export function SyncDetails({
  status,
  isOpen,
  onOpenChange,
}: {
  status: SyncStatus;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}) {
  const { actions } = useSyncStatus();
  const { locale } = useBranding();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (next: boolean) => {
    if (!next) {
      setEditing(false);
      setError(null);
    }
    onOpenChange(next);
  };

  async function syncNow() {
    setBusy(true);
    setError(null);
    try {
      await actions.syncNow();
    } catch (reason) {
      setError(commandMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog isOpen={isOpen} onOpenChange={change} width="min(36rem, 92vw)">
      <DialogHeader
        title="Sync details"
        subtitle={status.till ? `${status.till.name}, ${status.till.code}` : undefined}
        onOpenChange={change}
      />
      <VStack gap={4} paddingInline={5} paddingBlockEnd={5}>
        {error && <Banner status="error" title={error} />}
        <dl className="m-0 flex flex-col gap-3">
          <Detail label="Server">{status.online ? 'Online' : 'Offline'}</Detail>
          <Detail label="Waiting to be sent">{countSales(status.unsentSales, locale)}</Detail>
          {status.oldestUnsentAt && (
            <Detail label="Oldest unsent sale">{formatMoment(status.oldestUnsentAt, locale)}</Detail>
          )}
          <Detail label="Last sent">{formatMoment(status.lastPushAt, locale)}</Detail>
          <Detail label="Last updated from the server">{formatMoment(status.lastPullAt, locale)}</Detail>
          <Detail label="Clock">{clockText(status.clockDriftMs, locale)}</Detail>
          <Detail label="Last error">{status.lastError ?? 'None'}</Detail>
          <Detail label="App version">{status.appVersion}</Detail>
          {status.till && !editing && <Detail label="Server address">{status.till.serverUrl}</Detail>}
        </dl>
        {status.till && editing ? (
          <ServerAddressForm current={status.till.serverUrl} onDone={() => setEditing(false)} />
        ) : (
          <>
            <Divider />
            <HStack gap={2} justify="end" wrap="wrap">
              {status.till && <Button label="Change server address" onClick={() => setEditing(true)} />}
              <Button label="Sync now" variant="primary" isLoading={busy} onClick={() => void syncNow()} />
            </HStack>
            <Text as="p" color="secondary" size="sm">
              The till syncs by itself. Sync now skips the wait after a failed try.
            </Text>
          </>
        )}
      </VStack>
    </Dialog>
  );
}
