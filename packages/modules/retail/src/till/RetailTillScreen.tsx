import type { TillScreenProps } from '@stackpos/core';
import { useState } from 'react';
import { CartPanel } from './CartPanel.js';
import { PaymentPanel } from './PaymentPanel.js';
import { ProductPicker } from './ProductPicker.js';
import { SaleDone } from './SaleDone.js';

/** The shop counter (spec 0009, *Selling*): products on one side, the cart on the other, then cash and change. */
export function RetailTillScreen(props: TillScreenProps) {
  const { items, cart, priced, onCartChange, saleState, saleError, sell, finished, receipt, drawer, onNewSale } = props;
  const [paying, setPaying] = useState(false);

  if (finished) {
    return (
      <SaleDone
        sale={finished}
        receipt={receipt}
        drawer={drawer}
        onNewSale={() => {
          setPaying(false);
          onNewSale();
        }}
      />
    );
  }
  // While a sale is being saved or looked for, the payment screen is the only one, also after a lock.
  const showPayment = saleState !== 'free' || (paying && cart.lines.length > 0);
  return (
    <div className="flex min-h-0 flex-1 max-lg:flex-col">
      <section aria-label={showPayment ? 'Payment' : 'Products'} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {showPayment ? (
          <PaymentPanel
            total={priced.total}
            saleState={saleState}
            {...(saleError === undefined ? {} : { saleError })}
            onPay={sell}
            onBack={() => setPaying(false)}
          />
        ) : (
          <ProductPicker items={items} cart={cart} onCartChange={onCartChange} />
        )}
      </section>
      <CartPanel
        cart={cart}
        priced={priced}
        onCartChange={onCartChange}
        isFrozen={showPayment}
        {...(saleError === undefined || showPayment ? {} : { saleError })}
        onPay={() => setPaying(true)}
      />
    </div>
  );
}
