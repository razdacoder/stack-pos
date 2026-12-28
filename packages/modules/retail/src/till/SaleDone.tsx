import type { FinishedSale } from '@stackpos/core';
import { Button, Heading, MoneyText, Text, VStack } from '@stackpos/ui';

/** The change to hand back and the order number, until New sale is pressed. */
export function SaleDone({ sale, onNewSale }: { sale: FinishedSale; onNewSale: () => void }) {
  return (
    <VStack gap={6} align="center" justify="center" className="flex-1 p-6 text-center">
      <output className="flex flex-col items-center gap-2">
        <Heading level={2}>{sale.changeGiven > 0 ? 'Give change' : 'No change to give'}</Heading>
        <MoneyText amount={sale.changeGiven} size="4xl" weight="bold" />
        <Text as="p" color="secondary">
          Order {sale.orderNumber} is saved.
        </Text>
      </output>
      <dl className="m-0 grid grid-cols-2 gap-x-6 gap-y-1 text-start">
        <dt className="text-secondary">Total</dt>
        <dd className="m-0 text-end">
          <MoneyText amount={sale.total} />
        </dd>
        <dt className="text-secondary">Cash given</dt>
        <dd className="m-0 text-end">
          <MoneyText amount={sale.tendered} />
        </dd>
      </dl>
      <Button label="New sale" variant="primary" size="lg" onClick={onNewSale} />
    </VStack>
  );
}
