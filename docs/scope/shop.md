# Shop operations (Slices 3 and 4)

Thicken the first sale into a full retail day, then add background jobs and reports. Back to [index](index.md).

## Slice 3: A full shop day

### 14. Staff, roles & permissions · needs a decision
Owner, manager and cashier roles plus module roles, string permission keys, branch access, PINs, and an audit log of sensitive actions.
**Done when:** a cashier cannot refund or void without a manager; users only see branches they are assigned; sensitive actions appear in the audit log with who, which device, and what changed.
- [ ] Design it (spec): `/architect staff, roles & permissions`

### 15. Shifts & cash reconciliation · needs a decision
Open and close shifts per till and user, with opening float, cash movements, expected versus counted cash.
**Done when:** closing a shift shows expected cash that matches the shift's cash sales, refunds and movements; works offline and syncs.
- [ ] Design it (spec): `/architect shifts & cash reconciliation`

### 16. Catalog management · needs a decision
Categories, products, variants with SKU and barcode, modifier groups, tax rates and discounts in the dashboard, with catalog versioning so tills re pull.
**Done when:** a manager builds a full retail catalog in the dashboard; tills pick up changes automatically; editing a product never changes past orders.
- [ ] Design it (spec): `/architect catalog management`

### 17. Retail selling screen · needs a decision
Keyboard first till screen: scan or search, cart, item and order discounts, quick pay, split payment across methods.
**Done when:** scanning hits the local cache with no network call; a cashier can sell 3 items, apply a discount and split cash and card, fully offline.
- [ ] Design it (spec): `/architect retail selling screen`

### 18. Customers & store credit · needs a decision
Customer records attached to orders, with a store credit balance usable as a payment method.
**Done when:** a cashier finds or adds a customer at the till; store credit can be issued and spent; the balance stays correct across offline tills after sync.
- [ ] Design it (spec): `/architect customers & store credit`

### 19. Inventory & stock · needs a decision
Stock levels and movements, deducted on sale completion, switched on per module, with low stock alerts.
**Done when:** completing a sale deducts stock; returns put it back; low stock items are flagged in the dashboard; restaurants can leave it off.
- [ ] Design it (spec): `/architect inventory & stock`

### 20. Returns, refunds & exchanges · needs a decision
Returns and exchanges linked to the original order, refunds approved by a manager.
**Done when:** a return references its original order; a refund cannot exceed what was paid; an exchange settles the price difference; refunds show in shift cash.
- [ ] Design it (spec): `/architect returns, refunds & exchanges`

### 45. Sync conflicts review · needs a decision · from spec 0007
A dashboard list where a manager sees what tills did offline that broke a rule (price differences, refused or flagged moves, payment mismatches) and marks each one resolved.
**Done when:** every open conflict shows the order, the till and a plain reason; a manager can resolve one with a note; the dashboard shows how many are waiting.
- [ ] Design it (spec): `/architect sync conflicts review`

## Slice 4: Background jobs & reports

### 21. Job queue & worker · needs a decision
Database backed job queue with a worker that claims jobs, retries with backoff, and leaves failed jobs visible in the dashboard.
**Done when:** a job inserted by the API runs in the worker within seconds; failures retry then stay visible with their error; two workers never run the same job.
- [ ] Design it (spec): `/architect job queue & worker`

### 22. Reports, exports & imports · needs a decision
Sales by day, product, payment method and staff, shift reconciliation, CSV and Excel export, and product CSV import, all run by the worker.
**Done when:** each report matches the raw orders for a test day; an export downloads from the dashboard; a product CSV import creates the catalog and reports bad rows.
- [ ] Design it (spec): `/architect reports, exports & imports`
