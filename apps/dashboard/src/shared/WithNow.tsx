import { Text, VStack } from '@stackpos/ui';
import type { ReactNode } from 'react';

/** A field, with what someone else saved in it when that differs from what was typed. */
export function WithNow({ show, now, children }: { show: boolean; now: ReactNode; children: ReactNode }) {
  return (
    <VStack gap={1}>
      {children}
      {show && (
        <Text size="sm" color="secondary" className="whitespace-pre-line">
          Now saved: {now}
        </Text>
      )}
    </VStack>
  );
}
