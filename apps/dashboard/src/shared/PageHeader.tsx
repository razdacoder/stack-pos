import { Heading, HStack, Text, VStack } from '@stackpos/ui';
import type { ReactNode } from 'react';

/** A page's title, one line on what it is for, and its main action. */
export function PageHeader({ title, about, action }: { title: string; about: string; action?: ReactNode }) {
  return (
    <HStack gap={3} align="start" justify="between" wrap="wrap">
      <VStack gap={1}>
        <Heading level={1}>{title}</Heading>
        <Text as="p" color="secondary">
          {about}
        </Text>
      </VStack>
      {action}
    </HStack>
  );
}
