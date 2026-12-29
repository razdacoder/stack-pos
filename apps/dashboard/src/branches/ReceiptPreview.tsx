import { receiptWords, tidyFooter } from '@stackpos/core';
import { Card, Divider, Text, VStack } from '@stackpos/ui';
import type { BranchDraft } from './BranchForm';

/** The head and footer of a receipt, in the order the till prints them. The logo sits above it on paper. */
export function ReceiptPreview({ businessName, branch }: { businessName: string; branch: BranchDraft }) {
  const [address, phoneNumber, footer] = [
    branch.address.trim(),
    branch.phoneNumber.trim(),
    tidyFooter(branch.receiptFooter),
  ];
  return (
    <VStack gap={2}>
      <Text size="sm" weight="semibold">
        How it prints
      </Text>
      <Card padding={5}>
        <VStack gap={3} className="mx-auto max-w-xs text-center break-words">
          <VStack gap={0}>
            <Text weight="bold">{businessName}</Text>
            <Text>{branch.name.trim()}</Text>
            {address && <Text>{address}</Text>}
            {phoneNumber && <Text>{receiptWords.phone(phoneNumber)}</Text>}
          </VStack>
          <Divider />
          <Text size="sm" color="secondary">
            Items, total and payment
          </Text>
          <Divider />
          {footer ? (
            <Text className="whitespace-pre-line">{footer}</Text>
          ) : (
            <Text size="sm" color="secondary">
              No footer
            </Text>
          )}
        </VStack>
      </Card>
    </VStack>
  );
}
