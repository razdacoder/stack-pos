import type { SyncStatus } from '@stackpos/core';
import { Banner, BrandMark, Button, HStack, StatusChip, Text, useBranding, VStack } from '@stackpos/ui';
import { useState } from 'react';
import { SyncDetails } from './SyncDetails.js';
import { syncView } from './sync-view.js';
import { useNow } from './use-now.js';

/** Always on screen: which till this is, whether it is online, and how many sales wait (spec 0008, AC-25). */
export function StatusBar({ status, onPairAgain }: { status: SyncStatus; onPairAgain?: () => void }) {
  const { locale } = useBranding();
  const [open, setOpen] = useState(false);
  const view = syncView(status, useNow(), locale);
  return (
    <VStack as="header" gap={0} className="border-b border-border bg-surface">
      <HStack gap={4} align="center" justify="between" wrap="wrap" paddingInline={4} paddingBlock={2}>
        <HStack gap={3} align="center">
          <BrandMark />
          {status.till && (
            <Text color="secondary">
              {status.till.name} ({status.till.code})
            </Text>
          )}
        </HStack>
        <HStack gap={2} align="center" wrap="wrap">
          <output className="flex flex-wrap gap-2" aria-label="Sync status">
            <StatusChip {...view.connection} />
            <StatusChip {...view.unsent} />
          </output>
          <Button label="Sync details" onClick={() => setOpen(true)} />
        </HStack>
      </HStack>
      {view.notices.length > 0 && (
        <div>
          {view.notices.map((notice) => (
            <Banner
              key={notice.key}
              container="section"
              status={notice.status}
              title={notice.title}
              description={notice.description}
              endContent={
                notice.key === 'till_unknown' && onPairAgain ? (
                  <Button label="Pair again" onClick={onPairAgain} />
                ) : undefined
              }
            />
          ))}
        </div>
      )}
      <SyncDetails status={status} isOpen={open} onOpenChange={setOpen} />
    </VStack>
  );
}
