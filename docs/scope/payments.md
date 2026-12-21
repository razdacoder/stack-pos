# Payments (Slice 5)

Configurable payment integrations per deployment: businesses keep the card terminals they already have, and can send payment links. Back to [index](index.md).

### 23. Configurable payment providers · needs a decision
A provider interface in the core, configured per deployment, with manual recording of terminal payments (cashier picks the provider, e.g. Moniepoint or OPay, and enters the reference).
**Done when:** an owner enables and configures providers in settings; a cashier records a terminal payment with provider and reference, offline too; reports break payments down by provider.
- [ ] Design it (spec): `/architect configurable payment providers`

### 24. Direct terminal integration · needs a decision · GA
The till sends the amount to a supported terminal and gets the result back, with no retyping. Start with one provider, add more behind the same interface.
**Done when:** for the first provider, a card payment started at the till completes or fails on the terminal and the order updates by itself; a lost connection never records a payment twice; manual recording stays available as a fallback.
- [ ] Design it (spec): `/architect direct terminal integration`

### 25. Payment links · needs a decision · GA
One configurable gateway (e.g. Paystack) to send a payment link for an order balance, confirmed by the gateway.
**Done when:** staff send a link for an order's balance; a test mode payment confirms it end to end and updates the balance; a repeated confirmation is ignored.
- [ ] Design it (spec): `/architect payment links`
