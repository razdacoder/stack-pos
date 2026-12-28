import { MAX_LINE_QUANTITY } from '@stackpos/core';
import { Dialog, DialogHeader, Text, TillKeypad, VStack } from '@stackpos/ui';
import { useState } from 'react';

/** Types a quantity, for more than a few presses of the plus button. */
export function QuantityDialog({
  name,
  onSet,
  onClose,
}: {
  name: string;
  onSet: (quantity: number) => void;
  onClose: () => void;
}) {
  const [entry, setEntry] = useState('');
  const quantity = Number(entry);
  return (
    <Dialog isOpen onOpenChange={onClose} purpose="form" width="min(24rem, 92vw)">
      <DialogHeader title="How many?" subtitle={name} onOpenChange={onClose} />
      <VStack gap={4} paddingInline={5} paddingBlockEnd={5}>
        <output className="block text-center" aria-label="Quantity">
          <Text size="3xl" weight="bold" hasTabularNumbers>
            {entry || '0'}
          </Text>
        </output>
        <TillKeypad
          value={entry}
          onChange={setEntry}
          maxLength={String(MAX_LINE_QUANTITY).length}
          onConfirm={() => {
            if (quantity >= 1) onSet(quantity);
          }}
          messages={{ label: 'Quantity', confirm: 'Set' }}
        />
      </VStack>
    </Dialog>
  );
}
