import { Heading, Text, VStack } from '@stackpos/ui';
import { useId } from 'react';

/** Shown for a direct URL to a module that is off (spec 0004, AC-13). The shell owns the main landmark. */
export function ModuleOff({ moduleKey }: { moduleKey: string }) {
  const headingId = useId();
  return (
    <VStack as="section" aria-labelledby={headingId} gap={2} padding={8} maxWidth={640}>
      <Heading level={1} id={headingId}>
        This module is off
      </Heading>
      <Text as="p" color="secondary">
        The “{moduleKey}” module is not switched on for this business or branch. An owner can turn it on in settings.
      </Text>
    </VStack>
  );
}
