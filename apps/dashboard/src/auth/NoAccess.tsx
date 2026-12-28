import { Heading, Text, VStack } from '@stackpos/ui';

/** Shown for a page this person has no permission for (spec 0009, AC-8). The API refuses its data too. */
export function NoAccess() {
  return (
    <VStack gap={2} padding={8} maxWidth={640}>
      <Heading level={1}>You can’t open this page</Heading>
      <Text as="p" color="secondary">
        Your role does not include it. The owner can tell you who looks after this part of the shop.
      </Text>
    </VStack>
  );
}
