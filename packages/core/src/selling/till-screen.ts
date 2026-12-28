import type { SellableItem } from '../contracts/tauri/orders.js';
import type { Money } from '../values/money.js';
import type { Cart } from './cart.js';
import type { PricedCart } from './cash-sale.js';

/** `free`: sell. `saving`: Pay was pressed. `checking`: nobody knows yet whether the sale was saved. */
export type SaleState = 'free' | 'saving' | 'checking';

/** What a finished sale shows. */
export interface FinishedSale {
  readonly orderNumber: string;
  readonly total: Money;
  readonly tendered: Money;
  readonly changeGiven: Money;
}

/**
 * What the till app hands to a module's selling screen (spec 0009, Selling). The app owns the cart, the person
 * and the saving, so a screen only draws and asks.
 */
export interface TillScreenProps {
  readonly items: readonly SellableItem[];
  readonly cart: Cart;
  readonly priced: PricedCart;
  readonly onCartChange: (cart: Cart) => void;
  /** `saving` and `checking` freeze the cart. */
  readonly saleState: SaleState;
  /** Why the last try to pay was refused, to show beside Pay. */
  readonly saleError?: string;
  /** Pays in cash. The outcome arrives through `finished`, `saleState` and `saleError`. */
  readonly sell: (tendered: Money) => void;
  /** The sale just made, until `onNewSale`. */
  readonly finished?: FinishedSale;
  readonly onNewSale: () => void;
}
