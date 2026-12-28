import {
  changeFor,
  decimalSeparator,
  money,
  moneyInputText,
  parseMoneyInput,
  type Money,
  type SaleState,
} from '@stackpos/core';
import {
  Banner,
  Button,
  Heading,
  HStack,
  Icon,
  MoneyText,
  Spinner,
  Text,
  TillKeypad,
  useBranding,
  VStack,
} from '@stackpos/ui';
import { useState } from 'react';

/** Cash given and change (spec 0009, AC-20). Nothing here can be pressed while a sale is being saved or looked for. */
export function PaymentPanel({
  total,
  saleState,
  saleError,
  onPay,
  onBack,
}: {
  total: Money;
  saleState: SaleState;
  saleError?: string;
  onPay: (tendered: Money) => void;
  onBack: () => void;
}) {
  const { locale, currencyMinorUnitDigits: digits } = useBranding();
  const separator = decimalSeparator(locale);
  const [entry, setEntry] = useState('');
  const read = (text: string) => parseMoneyInput(text, { minorUnitDigits: digits, decimalSeparator: separator });
  const amount = read(entry);
  const given = amount.ok ? amount.minor : null;
  const change = given === null ? undefined : changeFor(total, money(given));
  const isFree = saleState === 'free';

  if (saleState === 'checking') {
    return (
      <VStack gap={4} align="center" justify="center" className="flex-1 p-6 text-center">
        <Spinner aria-label="Checking" />
        <div role="alert">
          <Heading level={2}>Checking whether this sale was saved</Heading>
        </div>
        <Text as="p" color="secondary">
          Don't take the money again. This page goes on by itself as soon as the till knows.
        </Text>
      </VStack>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-6">
      <VStack gap={5} className="mx-auto w-full max-w-md">
        <HStack gap={3} align="center" justify="between">
          <Heading level={2}>Cash payment</Heading>
          <Button
            label="Back to cart"
            variant="ghost"
            icon={<Icon icon="chevronLeft" />}
            isDisabled={!isFree}
            onClick={onBack}
          />
        </HStack>
        {saleError && <Banner status="error" title={saleError} />}
        <dl className="m-0 flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-secondary">To pay</dt>
            <dd className="m-0">
              <MoneyText amount={total} size="xl" weight="semibold" />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-secondary">Cash given</dt>
            <dd className="m-0">
              <MoneyText amount={given ?? 0} size="xl" weight="semibold" />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 border-t border-border pt-2">
            <dt className="text-secondary">{given === null || change !== undefined ? 'Change' : 'Still short'}</dt>
            <dd className="m-0">
              <output aria-label="Change">
                <MoneyText amount={change ?? (given === null ? 0 : total - given)} size="2xl" weight="bold" />
              </output>
            </dd>
          </div>
        </dl>
        <Button
          label="Exact amount"
          size="lg"
          width="100%"
          isDisabled={!isFree}
          onClick={() => setEntry(moneyInputText(total, digits, separator))}
        />
        <TillKeypad
          value={entry}
          // A key that would make no amount, such as a third decimal, does nothing.
          onChange={(next) => read(next).ok && setEntry(next)}
          allowDecimal={digits > 0}
          hasDoubleZero={digits === 0}
          isDisabled={!isFree}
          onConfirm={() => {
            if (given !== null && change !== undefined) onPay(money(given));
          }}
          messages={{ label: 'Cash given', confirm: 'Take payment' }}
        />
        <Text as="p" color="secondary" className="min-h-6 text-center">
          {saleState === 'saving'
            ? 'Saving the sale'
            : given !== null && change === undefined
              ? 'The cash given is less than the total.'
              : ''}
        </Text>
      </VStack>
    </div>
  );
}
