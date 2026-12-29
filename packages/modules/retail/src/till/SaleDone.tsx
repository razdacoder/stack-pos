import type { FinishedSale, SaleDrawer, SaleReceipt } from '@stackpos/core';
import { Banner, Button, Heading, HStack, MoneyText, StatusChip, Text, VStack } from '@stackpos/ui';

const RECEIPT_CHIPS = {
  printing: { status: 'info', label: 'Printing the receipt' },
  printed: { status: 'success', label: 'Receipt printed' },
  sent: { status: 'neutral', label: 'Receipt sent to the printer' },
} as const;

/** How the receipt goes (spec 0010, AC-10). */
function ReceiptState({ state, problem }: SaleReceipt) {
  return (
    <output aria-label="Receipt" className="text-start empty:hidden">
      {state === 'failed' ? (
        <Banner status="error" title="The receipt did not print" description={problem} />
      ) : (
        state !== 'off' && <StatusChip {...RECEIPT_CHIPS[state]} />
      )}
    </output>
  );
}

function printLabel({ state, isCopy }: SaleReceipt): string {
  if (state === 'failed') return 'Try again';
  return isCopy ? 'Print again' : 'Print receipt';
}

/** The change to hand back and the order number, until New sale is pressed. */
export function SaleDone({
  sale,
  receipt,
  drawer,
  onNewSale,
}: {
  sale: FinishedSale;
  receipt?: SaleReceipt | undefined;
  drawer?: SaleDrawer | undefined;
  onNewSale: () => void;
}) {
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
      {/* Always there, so a screen reader hears when the drawer turns out to be stuck. */}
      <div role="alert" className="text-start empty:hidden">
        {drawer && (
          <Banner
            status="warning"
            title={drawer.problem}
            endContent={drawer.retry && <Button label="Try the drawer again" onClick={drawer.retry} />}
          />
        )}
      </div>
      {receipt && <ReceiptState {...receipt} />}
      <HStack gap={3} justify="center" wrap="wrap">
        {receipt && (
          <Button
            label={printLabel(receipt)}
            size="lg"
            isDisabled={receipt.state === 'printing'}
            onClick={receipt.print}
          />
        )}
        <Button label="New sale" variant="primary" size="lg" onClick={onNewSale} />
      </HStack>
    </VStack>
  );
}
