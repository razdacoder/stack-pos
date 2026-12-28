import { addToCart, searchItems, type Cart, type SellableItem } from '@stackpos/core';
import { Button, ClickableCard, EmptyState, MoneyText, Text, TextInput, VStack } from '@stackpos/ui';
import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type UIEvent } from 'react';

/** How many products are drawn at first, and added each time the end comes near. */
export const PRODUCTS_PER_STEP = 60;
/** A step is drawn this many per frame, as each costs the till's web view about 2 ms: 60 at once stops the scroll. */
const PRODUCTS_PER_FRAME = 4;
/** How close to the end, in pixels, the next ones are added. */
const NEAR_END = 600;

/** One product, as a large button. Drawn again only when the product changes, so 10,000 of them stay quick. */
const ProductButton = memo(function ProductButton({
  item,
  onAdd,
}: {
  item: SellableItem;
  onAdd: (item: SellableItem) => void;
}) {
  const name = item.variantName ? `${item.productName}, ${item.variantName}` : item.productName;
  return (
    <li>
      <ClickableCard label={`Add ${name}`} padding={4} height="100%" onClick={() => onAdd(item)}>
        <VStack gap={2} justify="between" className="h-full min-h-20">
          <span className="line-clamp-2 break-words">
            <Text weight="semibold">{name}</Text>
          </span>
          <MoneyText amount={item.unitPrice} color="secondary" />
        </VStack>
      </ClickableCard>
    </li>
  );
});

/** The branch's products, found by name or SKU (spec 0009, AC-18). */
export function ProductPicker({
  items,
  cart,
  onCartChange,
}: {
  items: readonly SellableItem[];
  cart: Cart;
  onCartChange: (cart: Cart) => void;
}) {
  const [text, setText] = useState('');
  const [drawn, setDrawn] = useState(PRODUCTS_PER_STEP);
  const wanted = useDeferredValue(text);
  const found = useMemo(() => searchItems(items, wanted), [items, wanted]);

  // The buttons keep one handler for good, so adding to the cart draws none of them again.
  const latest = useRef({ cart, onCartChange });
  useLayoutEffect(() => {
    latest.current = { cart, onCartChange };
  });
  const [add] = useState(() => (item: SellableItem) => {
    latest.current.onCartChange(addToCart(latest.current.cart, item));
  });

  // Asking for more draws the start of a step; the rest of that step follows, a few per frame.
  const more = () => setDrawn((count) => count + PRODUCTS_PER_FRAME);
  const midStep = drawn % PRODUCTS_PER_STEP !== 0 && drawn < found.length;
  useEffect(() => {
    if (!midStep) return;
    const frame = requestAnimationFrame(() => setDrawn(drawn + PRODUCTS_PER_FRAME));
    return () => cancelAnimationFrame(frame);
  }, [midStep, drawn]);

  const onScroll = ({ currentTarget: list }: UIEvent<HTMLDivElement>) => {
    if (!midStep && drawn < found.length && list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_END) more();
  };

  if (items.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <EmptyState
          title="No products yet"
          description="Add them on the dashboard, under Products. They arrive here by themselves."
        />
      </div>
    );
  }
  return (
    <>
      <div className="p-4">
        <TextInput
          label="Find a product"
          placeholder="Name or SKU"
          type="search"
          value={text}
          onChange={(next) => {
            setText(next);
            setDrawn(PRODUCTS_PER_STEP);
          }}
          hasClear
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4" onScroll={onScroll}>
        {found.length === 0 ? (
          <EmptyState title="No product found" description={`Nothing has "${wanted.trim()}" in its name or SKU.`} />
        ) : (
          <>
            <ul
              className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 xl:grid-cols-4"
              aria-label="Products"
            >
              {found.slice(0, drawn).map((item) => (
                <ProductButton key={item.variantId} item={item} onAdd={add} />
              ))}
            </ul>
            {drawn < found.length && (
              <div className="flex justify-center pt-4">
                <Button label="Show more products" onClick={more} />
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
