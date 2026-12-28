import {
  EMPTY_CART,
  MAX_LINE_QUANTITY,
  removeLine,
  setQuantity,
  type Cart,
  type CartLine,
  type Money,
  type PricedCart,
} from '@stackpos/core';
import { Banner, Button, Heading, HStack, Icon, IconButton, MoneyText, Text, useBranding, VStack } from '@stackpos/ui';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { QuantityDialog } from './QuantityDialog.js';

const nameOf = ({ item }: CartLine) =>
  item.variantName ? `${item.productName}, ${item.variantName}` : item.productName;

function Line({
  line,
  total,
  isFrozen,
  onQuantity,
  onRemove,
  onType,
}: {
  line: CartLine;
  total: Money | undefined;
  isFrozen: boolean;
  onQuantity: (quantity: number) => void;
  onRemove: () => void;
  onType: () => void;
}) {
  const { locale } = useBranding();
  const name = nameOf(line);
  const quantity = new Intl.NumberFormat(locale).format(line.quantity);
  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 break-words">
          <Text weight="semibold">{name}</Text>
          <span className="block">
            <MoneyText amount={line.item.unitPrice} color="secondary" size="sm" />
          </span>
        </span>
        <MoneyText amount={total ?? 0} weight="semibold" />
      </div>
      {isFrozen ? (
        <Text color="secondary" hasTabularNumbers>
          Quantity {quantity}
        </Text>
      ) : (
        <HStack gap={2} align="center" justify="between">
          <HStack gap={1} align="center">
            <IconButton
              label={`One less ${name}`}
              icon={<Icon icon={Minus} />}
              size="sm"
              isDisabled={line.quantity <= 1}
              onClick={() => onQuantity(line.quantity - 1)}
            />
            <Button
              label={`Change the quantity of ${name}, now ${quantity}`}
              size="sm"
              variant="ghost"
              onClick={onType}
            >
              <span className="min-w-8 text-center tabular-nums">{quantity}</span>
            </Button>
            <IconButton
              label={`One more ${name}`}
              icon={<Icon icon={Plus} />}
              size="sm"
              isDisabled={line.quantity >= MAX_LINE_QUANTITY}
              onClick={() => onQuantity(line.quantity + 1)}
            />
          </HStack>
          <IconButton
            label={`Remove ${name}`}
            icon={<Icon icon={Trash2} />}
            size="sm"
            variant="ghost"
            onClick={onRemove}
          />
        </HStack>
      )}
    </li>
  );
}

function Amount({ label, amount }: { label: string; amount: Money }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-secondary">{label}</dt>
      <dd className="m-0">
        <MoneyText amount={amount} />
      </dd>
    </div>
  );
}

/** What is being sold, with quantities, tax and total. `isFrozen` shows it without its buttons. */
export function CartPanel({
  cart,
  priced,
  onCartChange,
  isFrozen,
  saleError,
  onPay,
}: {
  cart: Cart;
  priced: PricedCart;
  onCartChange: (cart: Cart) => void;
  isFrozen: boolean;
  saleError?: string;
  onPay: () => void;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  const typed = cart.lines.find((line) => line.key === typing);
  const isEmpty = cart.lines.length === 0;
  // Tax that is part of the prices does not add up with the subtotal, so it is named differently.
  const isTaxIncluded = priced.subtotal - priced.discountTotal === priced.total;
  return (
    <section
      aria-labelledby="cart-title"
      // In a narrow window the cart keeps the lower half, and makes way for the payment.
      className={`flex min-h-0 flex-col border-border bg-surface max-lg:max-h-1/2 max-lg:border-t lg:w-96 lg:border-s ${isFrozen ? 'max-lg:hidden' : ''}`}
    >
      <HStack gap={3} align="center" justify="between" paddingInline={4} paddingBlock={3}>
        <Heading level={2} id="cart-title">
          Cart
        </Heading>
        {!isEmpty && !isFrozen && (
          <Button label="Clear cart" variant="ghost" size="sm" onClick={() => onCartChange(EMPTY_CART)} />
        )}
      </HStack>
      <div className="min-h-0 flex-1 overflow-y-auto px-4">
        {isEmpty ? (
          <Text as="p" color="secondary">
            Press a product to start a sale.
          </Text>
        ) : (
          <ul className="m-0 list-none p-0" aria-label="Cart lines">
            {cart.lines.map((line) => (
              <Line
                key={line.key}
                line={line}
                total={priced.lineTotals.get(line.key)}
                isFrozen={isFrozen}
                onQuantity={(quantity) => onCartChange(setQuantity(cart, line.key, quantity))}
                onRemove={() => onCartChange(removeLine(cart, line.key))}
                onType={() => setTyping(line.key)}
              />
            ))}
          </ul>
        )}
      </div>
      <VStack gap={3} padding={4} className="border-t border-border">
        {(priced.refusal ?? saleError) && <Banner status="error" title={priced.refusal ?? saleError} />}
        <dl className="m-0 flex flex-col gap-1">
          {priced.taxTotal > 0 && !isTaxIncluded && <Amount label="Subtotal" amount={priced.subtotal} />}
          {priced.taxTotal > 0 && <Amount label={isTaxIncluded ? 'Tax included' : 'Tax'} amount={priced.taxTotal} />}
          <div className="flex items-baseline justify-between gap-3">
            <dt>
              <Text size="lg" weight="semibold">
                Total
              </Text>
            </dt>
            <dd className="m-0" data-testid="cart-total">
              <MoneyText amount={priced.total} size="2xl" weight="bold" />
            </dd>
          </div>
        </dl>
        {!isFrozen && (
          <>
            {!isEmpty && !priced.refusal && priced.total <= 0 && (
              <Text as="p" color="secondary">
                A sale with a total of zero can't be paid.
              </Text>
            )}
            <Button
              label="Pay"
              variant="primary"
              size="lg"
              width="100%"
              isDisabled={isEmpty || priced.total <= 0}
              onClick={onPay}
            />
          </>
        )}
      </VStack>
      {typed && !isFrozen && (
        <QuantityDialog
          name={nameOf(typed)}
          onSet={(quantity) => {
            onCartChange(setQuantity(cart, typed.key, quantity));
            setTyping(null);
          }}
          onClose={() => setTyping(null)}
        />
      )}
    </section>
  );
}
