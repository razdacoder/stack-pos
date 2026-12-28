import { BrandMark, Text, VStack } from '@stackpos/ui';
import type { ReactNode } from 'react';

/** The frame of the pages outside the dashboard's own shell: a side panel, and the form beside it. */
export function EntryLayout({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh w-full flex-col bg-body md:flex-row">
      <aside
        aria-label="About this page"
        className="flex flex-col gap-8 border-b border-border bg-surface p-6 md:w-80 md:shrink-0 md:border-r md:border-b-0 md:p-10"
      >
        <BrandMark size="large" />
        {side}
        <div className="mt-auto hidden md:block">
          <Text color="secondary" size="sm">
            Stackpos runs your shop on your own server. Tills keep selling when the internet is down.
          </Text>
        </div>
      </aside>
      <VStack as="main" gap={6} className="w-full max-w-2xl min-w-0 p-6 md:p-10 lg:px-16 lg:py-14">
        {children}
      </VStack>
    </div>
  );
}
