import type { SellableItem } from '../contracts/tauri/orders.js';

/** The most units one line may hold. */
export const MAX_LINE_QUANTITY = 9_999;

/** One line of a cart. `item` is a snapshot from when it was added, so a later price change never touches it. */
export interface CartLine {
  /** Tells lines apart: one product can be on two lines at two prices. */
  readonly key: string;
  readonly item: SellableItem;
  /** Whole units. */
  readonly quantity: number;
}

/** What a cashier is about to sell. Not an order: it has no number and is saved nowhere until it is paid. */
export interface Cart {
  readonly lines: readonly CartLine[];
}

export const EMPTY_CART: Cart = { lines: [] };

/** Would these two sell the same way? Same variant, name, price and taxes. */
function sellsTheSame(a: SellableItem, b: SellableItem): boolean {
  return (
    a.variantId === b.variantId &&
    a.unitPrice === b.unitPrice &&
    a.productName === b.productName &&
    a.taxes.length === b.taxes.length &&
    a.taxes.every((tax, index) => {
      const other = b.taxes[index];
      return (
        other !== undefined &&
        tax.taxRateId === other.taxRateId &&
        tax.rateBp === other.rateBp &&
        tax.inclusive === other.inclusive
      );
    })
  );
}

const clamp = (quantity: number) => Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.trunc(quantity) || 1));

/**
 * Adds one unit. A product already in the cart goes up by one, unless its price or taxes changed since: then it gets
 * its own line at the new price (spec 0009, AC-19).
 */
export function addToCart(cart: Cart, item: SellableItem): Cart {
  const same = cart.lines.find((line) => sellsTheSame(line.item, item));
  if (same) return setQuantity(cart, same.key, same.quantity + 1);
  const next = cart.lines.reduce((highest, line) => Math.max(highest, Number(line.key)), 0) + 1;
  return { lines: [...cart.lines, { key: String(next), item, quantity: 1 }] };
}

/** Sets a line's quantity, kept between 1 and `MAX_LINE_QUANTITY`. */
export function setQuantity(cart: Cart, key: string, quantity: number): Cart {
  return { lines: cart.lines.map((line) => (line.key === key ? { ...line, quantity: clamp(quantity) } : line)) };
}

export function removeLine(cart: Cart, key: string): Cart {
  return { lines: cart.lines.filter((line) => line.key !== key) };
}

/** The products whose name or SKU holds the text, ignoring case. Empty text finds everything. */
export function searchItems(items: readonly SellableItem[], text: string): readonly SellableItem[] {
  const wanted = text.trim().toLowerCase();
  if (wanted === '') return items;
  return items.filter((item) =>
    [item.productName, item.variantName, item.sku].some((value) => value?.toLowerCase().includes(wanted)),
  );
}
