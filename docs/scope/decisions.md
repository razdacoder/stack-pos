# Decisions for the remaining MVP features

What `/architect` would ask about features 12 to 37 and 45, collected in one place so it can be answered in one sitting. Back to [index](index.md).

**How to use it.** Read the `needs you` items and fill in each `Answer:` line, or give your answers to Claude with `/autopilot answer`. Look over the `safe default` answers and change any you disagree with. Then approve with `/autopilot approve` (all) or `/autopilot approve 12 13` (some). Autopilot designs a feature only when its section is answered and approved.

Specs win over this file. Once a feature has a spec, its section here is history.

## 12. Deployment bundle & installer

**Approved:** yes

- **D12.1** · needs you · Which server can autopilot use to prove a clean install, with a domain pointing at it?
  - Suggested: Prove it in CI and in a local virtual machine first, with Caddy's own test certificate. You run it once on a real Ubuntu 24.04 VPS with a real domain before the first pilot.
  - Why: The done line asks for a clean VPS with HTTPS. That needs a server and a domain only you can provide.
  - Answer: Prove it in CI and in a local virtual machine first, with Caddy's own test certificate. You run it once on a real Ubuntu 24.04 VPS with a real domain before the first pilot.
- **D12.2** · needs you · Will you pay for a Windows code signing certificate now?
  - Suggested: Not yet. Build the CI step so it signs when the secret is there, and ship unsigned installers for tests until the first pilot.
  - Why: It costs money each year and needs identity checks. Without it Windows warns people when they install the till.
  - Answer: Not yet. Build the CI step so it signs when the secret is there, and ship unsigned installers for tests until the first pilot.
- **D12.3** · needs you · Are the container images private, and how does a customer's server get them?
  - Suggested: Private images on GHCR, with one read only pull token per deployment that you can revoke.
  - Why: Public images are simpler to install but give the product away.
  - Answer: Private images on GHCR, with one read only pull token per deployment that you can revoke.
- **D12.4** · safe default · Which systems does the install script support?
  - Answer: Ubuntu 24.04 LTS on amd64 and arm64, at least 2 CPUs and 4 GB of memory. The script installs Docker when it is missing, checks the machine first and says plainly what is wrong.
  - Why: One system tested well beats several half tested.
- **D12.5** · safe default · Public server or shop network?
  - Answer: Both. With a domain it sets up public HTTPS. Without one it serves plain HTTP on the local network, as spec 0001 decided.
  - Why: Settled in spec 0001, the installer only has to ask.
- **D12.6** · safe default · Where do secrets come from?
  - Answer: The installer generates them all, stores them in one root only `.env` file, prints the setup code and wizard address once, and can be run again without changing any of them.
  - Why: Nobody has to invent a password, and a second run is harmless.
- **D12.7** · safe default · Which desktop installers does CI build?
  - Answer: Windows (NSIS) first and Linux (AppImage and deb). macOS waits until a customer needs it.
  - Why: Tills in shops are mostly Windows. macOS needs a paid Apple account.

## 13. Error reporting & health

**Approved:** yes

- **D13.1** · needs you · Where do error and crash reports go?
  - Suggested: Store them in the deployment's own database and show them on the status page. Add an optional setting for a Sentry compatible address, off by default, that you can switch on per deployment.
  - Why: Works with no internet and no extra company handling data. The setting lets you watch pilots from one place later.
  - Answer: Store them in the deployment's own database and show them on the status page. Add an optional setting for a Sentry compatible address, off by default, that you can switch on per deployment.
- **D13.2** · safe default · How is personal data kept out?
  - Answer: Reports carry only allowed fields: error type, stack, route pattern, IDs, version and till code. Never request bodies, names, phones, emails or notes. A test sends an error stuffed with personal data and checks that none comes out.
  - Why: A list of what may go in is safer than a list of what must stay out.
- **D13.3** · safe default · How do till crashes arrive?
  - Answer: The till saves them locally and sends them when it is online, at most 50 waiting, repeats counted instead of stored.
  - Why: Tills crash offline too, and a crash loop must not fill the disk.
- **D13.4** · safe default · What does the status page show, and to whom?
  - Answer: Version, database, worker, job queue, last backup, disk space, and each till with last seen, version, unsent sales and parked events. Owners, and managers for their own branches.
  - Why: These are the things that stop a shop working. Parts that arrive with features 21 and 33 show "not set up yet" until then.
- **D13.5** · safe default · When is a till flagged?
  - Answer: When it has unsent sales older than 24 hours, any parked event, or has not been seen for 3 days. Shown on the status page and the home page. Sending alerts by message waits.
  - Why: The dashboard comes first, and there is no message sender yet.
- **D13.6** · safe default · How long are reports kept?
  - Answer: 30 days.
  - Why: Long enough to investigate, short enough to stay small.

## 14. Staff, roles & permissions

**Approved:** yes

- **D14.1** · needs you · How does a manager approve something at the till, such as a void, a refund or a big discount?
  - Suggested: The manager types their own PIN in a box on the cashier's screen. It works offline, covers that one action, and is written in the audit log.
  - Why: This is the main guard against theft at the till, so it should match how your shops work.
  - Answer: The manager types their own PIN in a box on the cashier's screen. It works offline, covers that one action, and is written in the audit log.
- **D14.2** · needs you · Can an owner create their own roles, or only use the built in ones?
  - Suggested: Built in roles only for the pilot (owner, manager, cashier and the module roles), with owners able to switch single permissions on or off for manager and cashier.
  - Why: Most shops need no more, and a full role builder is easy to misuse. It can be added later without a data change.
  - Answer: Built in roles only for the pilot (owner, manager, cashier and the module roles), with owners able to switch single permissions on or off for manager and cashier.
- **D14.3** · safe default · Who signs in where?
  - Answer: Owners and managers sign in to the dashboard with email and password, and to the till with a PIN. Cashiers and module roles use the till only.
  - Why: Fits what feature 10 built.
- **D14.4** · safe default · How does a manager get a first password?
  - Answer: The owner creates the manager and gets a one time link, valid for 72 hours, to pass on by hand. The same link resets a password.
  - Why: The product cannot send email yet.
- **D14.5** · safe default · What does branch access limit?
  - Answer: Managers and cashiers see and work only in branches they are assigned to, on the server and at the till. Owners see all. The server checks it on every request and every sync.
  - Why: The done line asks for it, and hiding things only on screen is not security.
- **D14.6** · safe default · How do existing roles get permissions added by a later release?
  - Answer: Each permission declares its default roles. On start the server adds newly introduced permissions to those roles once, and never brings back one an owner removed.
  - Why: Spec 0009 left this open. It keeps updates from locking people out or undoing choices.
- **D14.7** · safe default · What goes in the audit log screen?
  - Answer: Sign ins, voids, refunds, discounts that needed approval, drawer openings, price changes, staff, role, settings and till changes. Filter by person, till, action and date. Nobody can edit it.
  - Why: These are the actions an owner asks about when money is missing.
- **D14.8** · safe default · Extra sign in security?
  - Answer: A list of open sessions with a sign out button for each. No 2FA for shops in the MVP.
  - Why: Feature 38 requires 2FA for the vendor. For shops it can follow.

## 15. Shifts & cash reconciliation

**Approved:** yes

- **D15.1** · needs you · Must a shift be open before a till can sell?
  - Suggested: Yes for any sale, with a per branch switch to turn the rule off.
  - Why: Without it cash cannot be matched to a person. Some small shops may find it a burden.
  - Answer: Yes for any sale, with a per branch switch to turn the rule off.
- **D15.2** · needs you · Does the cashier see the expected cash before counting?
  - Suggested: No, a blind count. The difference shows after they confirm, and to managers.
  - Why: Showing it first lets a cashier type the expected figure and pocket the rest.
  - Answer: No, a blind count. The difference shows after they confirm, and to managers.
- **D15.3** · safe default · One drawer, one shift?
  - Answer: One open shift per till, owned by the person who opened it. Others may sell in it, and each sale keeps its own cashier.
  - Why: The schema already allows one open shift per till, and small shops share a drawer.
- **D15.4** · safe default · How is cash counted?
  - Answer: By notes and coins with a running total, or as one amount. Naira denominations are built in, other currencies use one amount.
  - Why: Counting by note catches mistakes.
- **D15.5** · safe default · Paid in and paid out?
  - Answer: Both need a reason and an amount. Paid out needs a manager's approval, paid in does not.
  - Why: Money leaving the drawer is the risk.
- **D15.6** · safe default · What if there is a difference?
  - Answer: The shift still closes. The difference and a note are saved and shown to managers. Nothing is corrected silently.
  - Why: Blocking the close only leads to false counts.
- **D15.7** · safe default · What if a shift is left open, or a late sale syncs after closing?
  - Answer: The till reminds after 16 hours, and a manager can close it at the till. The till works out expected cash offline and the server works it out again. A mismatch goes to the conflicts list.
  - Why: Follows how sync treats everything else.

## 16. Catalog management

**Approved:** yes

- **D16.1** · safe default · Can prices differ per branch?
  - Answer: Yes. A price set for the business, with an optional price and on or off switch per branch.
  - Why: The `branch_variants` table is already there for it.
- **D16.2** · safe default · How are variants made?
  - Answer: Up to 3 options (such as size and colour) produce the combinations, each with its own SKU, barcode and price. Simple products have one hidden variant.
  - Why: Covers clothing and drinks without a complex builder.
- **D16.3** · safe default · Barcode and SKU rules?
  - Answer: Unique among active variants. SKUs can be generated. Products with no barcode can get an internal one. Printing price labels waits.
  - Why: Two products with one barcode would sell the wrong thing.
- **D16.4** · needs you · Do prices include VAT by default?
  - Suggested: Yes. Prices include VAT at 7.5%, and the owner can change the rate and mark products as exempt or zero rated.
  - Why: Shelf prices in Nigerian shops normally include it. Confirm the rate and the exempt goods with an accountant.
  - Answer: Yes. Prices include VAT at 7.5%, and the owner can change the rate and mark products as exempt or zero rated.
- **D16.5** · safe default · Which discounts can be set up?
  - Answer: Percent or fixed amount, on an item or the whole order, each with a switch for "needs a manager". No scheduled offers, coupons or buy one get one.
  - Why: Matches the pricing engine from spec 0006.
- **D16.6** · safe default · Product images?
  - Answer: One per product, shrunk on upload, kept on the till for offline use.
  - Why: Restaurants and unlabelled goods need them.
- **D16.7** · safe default · Deleting?
  - Answer: Products are archived and can be restored. Past orders keep their own copy of names and prices.
  - Why: Settled in spec 0003.

## 17. Retail selling screen

**Approved:** yes

- **D17.1** · needs you · How much discount can a cashier give without a manager?
  - Suggested: Only the discounts set up in the catalog and not marked "needs a manager". A free typed discount or a changed price always needs approval.
  - Why: A business rule about trust, and a common leak.
  - Answer: Only the discounts set up in the catalog and not marked "needs a manager". A free typed discount or a changed price always needs approval.
- **D17.2** · safe default · How does scanning work?
  - Answer: Scanners act as a keyboard. A scan anywhere on the screen adds the item, a repeat raises the quantity, and an unknown code beeps and offers a search.
  - Why: Spec 0001 chose keyboard scanners and spec 0005 built the scanner guard.
- **D17.3** · safe default · Parked sales?
  - Answer: Up to 20 per till with a name or note. They survive a restart and can be resumed only on that till. Clearing one follows the void rules.
  - Why: Sharing them between tills needs the network and brings conflicts.
- **D17.4** · safe default · Which payment methods and split rules?
  - Answer: Cash, card and transfer, any mix, up to 10 payments. Card and transfer are recorded by hand until features 23 and 24. Change is given only from cash.
  - Why: Keeps the sum exact and the drawer right.
- **D17.5** · safe default · Items that are not in the catalog?
  - Answer: Allowed with a name and price, taxed at the business default rate, needing its own permission that managers have.
  - Why: Shops need it now and then. The default tax rate closes the gap spec 0006 noted.
- **D17.6** · safe default · Sale search?
  - Answer: Search by order number, amount, date or customer. Offline it covers sales stored on the till, online the whole branch.
  - Why: Replaces the last 50 list from feature 11.
- **D17.7** · safe default · Free sales, and items sold by weight?
  - Answer: A total of zero is allowed when a discount caused it. Quantities can have 3 decimals typed by hand. Reading a scale waits.
  - Why: The schema already stores thousandths.

## 18. Customers & store credit

**Approved:** yes

- **D18.1** · needs you · Can store credit be spent while the till is offline?
  - Suggested: No. Issuing and spending need the network. The till shows the last known balance and says why it cannot be used.
  - Why: Two offline tills could each spend the same balance. The safe choice costs some convenience.
  - Answer: No. Issuing and spending need the network. The till shows the last known balance and says why it cannot be used.
- **D18.2** · needs you · Can a customer buy on credit, so the balance goes below zero?
  - Suggested: Not in the MVP. The balance never goes below zero.
  - Why: Buying on trust is common in Nigerian shops, but it is a debt feature with limits, reminders and reports of its own.
  - Answer: Not in the MVP. The balance never goes below zero.
- **D18.3** · safe default · What identifies a customer?
  - Answer: The phone number, stored in international form, one active customer per number. The name is required, email and note are optional.
  - Why: Everyone has a phone number, and laundry pickup depends on it.
- **D18.4** · safe default · Two offline tills add the same person?
  - Answer: Both are kept, and the dashboard suggests merging them. Merging moves orders and credit through ledger entries.
  - Why: Spec 0003 already has merge entries.
- **D18.5** · safe default · Who can issue credit?
  - Answer: Refunds to credit follow the refund approval. Adding or removing credit by hand needs a manager and a reason. Credit does not expire.
  - Why: Credit is money.
- **D18.6** · safe default · Which customers does a till hold?
  - Answer: All of them, as spec 0008 decided, without email and note.
  - Why: Search has to work offline, with less personal data per machine.

## 19. Inventory & stock

**Approved:** yes

- **D19.1** · needs you · Can a till sell an item the system says is out of stock?
  - Suggested: Yes, with a warning. Stock may go below zero, and such items show on a "check these" list.
  - Why: Counts are often wrong, and refusing a customer who holds the item loses a sale. Some owners prefer a hard stop.
  - Answer: Yes, with a warning. Stock may go below zero, and such items show on a "check these" list.
- **D19.2** · safe default · What is stock counted per?
  - Answer: Per variant per branch, on only for products that track it, and switched on per module.
  - Why: Matches the schema and the done line.
- **D19.3** · safe default · Which movements exist?
  - Answer: Sale, return, received, adjusted (with a reason), count, and transfer between branches in one step.
  - Why: Covers daily work. Purchase orders and suppliers wait.
- **D19.4** · safe default · Cost price?
  - Answer: Record an optional cost when goods are received. No profit reports yet.
  - Why: Cost cannot be recovered later if it was never written down.
- **D19.5** · safe default · Low stock alerts?
  - Answer: A level per variant and branch, shown as a list and a count on the dashboard. No messages.
  - Why: Same as D13.5.
- **D19.6** · safe default · What does the till show?
  - Answer: The last known count for the branch, marked with its age when offline.
  - Why: Useful, and honest about being possibly old.

## 20. Returns, refunds & exchanges

**Approved:** yes

- **D20.1** · needs you · What is the return window, and are returns without a receipt allowed?
  - Suggested: 7 days by default, changeable per business, with a manager able to go past it. The original sale must always be found, by receipt barcode or search, so no return without a sale.
  - Why: A shop policy. Returns with no sale are the easiest way to steal cash.
  - Answer: 7 days by default, changeable per business, with a manager able to go past it. The original sale must always be found, by receipt barcode or search, so no return without a sale.
- **D20.2** · needs you · How is the money given back?
  - Suggested: In cash or store credit, or recorded as a manual card or transfer refund. Never more in cash than was paid in cash, unless a manager approves.
  - Why: Giving cash for card sales is a known fraud path, but refunds to cards are slow here.
  - Answer: In cash or store credit, or recorded as a manual card or transfer refund. Never more in cash than was paid in cash, unless a manager approves.
- **D20.3** · safe default · Can a return happen offline?
  - Answer: Yes when the till has the sale, with manager approval. The server checks again for double returns and flags them. Refunds to store credit need the network.
  - Why: Keeps the shop working while the server has the last word.
- **D20.4** · safe default · Partial returns and rounding?
  - Answer: Any quantity of any line. The last return of a line takes the remaining amount, so refunds add up to exactly what was paid.
  - Why: Asked for by spec 0006.
- **D20.5** · safe default · How is an exchange recorded?
  - Answer: One return order and one new sale, linked, with only the difference paid or refunded.
  - Why: Fits the order kinds and keeps reports true.
- **D20.6** · safe default · Does stock go back?
  - Answer: Asked per line: back on the shelf, or damaged. Damaged items are recorded and not sellable.
  - Why: Otherwise counts drift.
- **D20.7** · safe default · A wrong payment on an open order?
  - Answer: Voiding a succeeded payment needs a manager and a reason. A pending payment can be cancelled by the cashier, except one that is live on a terminal or link.
  - Why: Specs 0007 left this to features 20 and 23.

## 45. Sync conflicts review

**Approved:** yes

- **D45.1** · safe default · What can a manager do with a conflict?
  - Answer: Read it, open the order, write a note and mark it resolved. Parked events can also be tried again or dismissed. Resolving never changes an order by itself.
  - Why: Corrections go through a return or an adjustment, so there is one trail.
- **D45.2** · safe default · Who sees them?
  - Answer: Owners all, managers those of their branches, with a new permission. Dismissing a parked event is for owners, because it drops a record of a sale.
  - Why: The one action here that can lose data.
- **D45.3** · safe default · How are they shown?
  - Answer: One list with a plain sentence for each reason, open ones first, filters for till, branch, reason and date, and a count in the menu. Several can be resolved together with one note.
  - Why: A bad tax setting can create hundreds at once.
- **D45.4** · safe default · Are resolved ones kept?
  - Answer: Yes, with who, when and the note, and in the audit log.
  - Why: They explain differences later.

## 21. Job queue & worker

**Approved:** yes

- **D21.1** · safe default · How many jobs at once?
  - Answer: 2 per job runner, at most 1 heavy export among them, changeable by an env value.
  - Why: The smallest supported server has 2 CPUs.
- **D21.2** · safe default · Retries?
  - Answer: 5 tries with growing waits (about 10 seconds to 30 minutes), then failed and visible. Bad input fails at once.
  - Why: The jobs table already defaults to 5.
- **D21.3** · safe default · A runner dies in the middle of a job?
  - Answer: Jobs hold a lease that is renewed while they run. An expired lease returns the job to the queue. Every handler must be safe to run twice.
  - Why: Power cuts are normal here.
- **D21.4** · safe default · What can people do in the dashboard?
  - Answer: Owners see waiting, running and failed jobs with the error in plain words, and can retry or cancel.
  - Why: The done line asks for visible failures.
- **D21.5** · safe default · Timed jobs?
  - Answer: One small scheduler in the jobs role, in the business time zone, that runs a missed job once after a restart. No outside library.
  - Why: Spec 0001 made the jobs role the only owner of timed work.
- **D21.6** · safe default · How long are finished jobs kept?
  - Answer: 30 days, failed ones 90 days, export files 7 days.
  - Why: Keeps the server small.

## 22. Reports, exports & imports

**Approved:** no

- **D22.1** · needs you · Which day does a laundry payment belong to in the reports?
  - Suggested: Two separate figures: sales count on the day of collection, money received counts on the day it was paid. Every report says which one it shows.
  - Why: Spec 0007 dates laundry revenue to collection day. Your accountant should agree, since tax follows it.
  - Answer:
- **D22.2** · safe default · Which reports?
  - Answer: Sales by day, product, category, payment method and staff, tax, discounts, refunds, and shifts. Each filters by branch and dates.
  - Why: The scope's list, plus tax, which every owner needs.
- **D22.3** · safe default · Live or prepared?
  - Answer: Counted live from orders in SQL, up to one year per report.
  - Why: One shop's data is small, and prepared totals can drift.
- **D22.4** · safe default · What if a till has unsent sales?
  - Answer: The report shows "2 tills have sales that have not arrived yet".
  - Why: Otherwise a figure changes later and nobody knows why.
- **D22.5** · safe default · Exports?
  - Answer: CSV and Excel made by the worker, and PDF for shift reports. Kept 7 days and downloaded only by people allowed to see that report.
  - Why: Settled in spec 0001.
- **D22.6** · safe default · Product import?
  - Answer: CSV with a template. It first shows what will be added, changed and refused, then applies the good rows. Rows match on SKU. Bad rows come back as a CSV with reasons.
  - Why: An import that cannot be previewed ruins a catalog.

## 23. Configurable payment providers

**Approved:** no

- **D23.1** · needs you · Which providers are on the list at the start?
  - Suggested: Moniepoint, OPay, PalmPay and a bank terminal, plus "Other" with a name the owner types.
  - Why: You know which machines your first shops use.
  - Answer:
- **D23.2** · safe default · Is the reference required?
  - Answer: Required by default for card and transfer, with a switch per provider. The till warns when the same reference was used before.
  - Why: The reference is what lets an owner match the provider's statement.
- **D23.3** · safe default · How are provider keys stored?
  - Answer: Encrypted in the database with a key from the server's `.env`, never sent to a till or shown again after saving.
  - Why: Settled in spec 0003.
- **D23.4** · safe default · Per business or per branch?
  - Answer: Set up for the business, with a switch and own keys per branch when needed.
  - Why: Branches often have different terminals.
- **D23.5** · safe default · Provider fees?
  - Answer: Not calculated in the MVP.
  - Why: Fees change and differ per contract.

## 24. Direct terminal integration

**Approved:** no

- **D24.1** · needs you · Which provider comes first, and do you have a developer account and a test terminal?
  - Suggested: The provider your first pilot shop already uses. Build against its official documentation with a simulator, and do not call it done before one real terminal has been tested by you.
  - Why: Access depends on a contract with the provider. Autopilot will stop at this feature until you have it.
  - Answer:
- **D24.2** · needs you · May this feature move after the first pilot if the provider is slow to give access?
  - Suggested: Yes. Recording terminal payments by hand (feature 23) covers the pilot.
  - Why: It is the feature most likely to block the rest.
  - Answer:
- **D24.3** · safe default · Who talks to the terminal?
  - Answer: The server, when the provider offers a cloud service, and the till's Rust core when the terminal is on the shop's network. Both sit behind the feature 23 interface.
  - Why: Depends on the provider, and the interface hides it.
- **D24.4** · safe default · The connection drops in the middle?
  - Answer: The payment stays pending with one key of its own. The till asks the provider for the result before anything else, and never sends the amount again by itself. A person can settle it after checking the terminal.
  - Why: The done line: a lost connection never records a payment twice.
- **D24.5** · safe default · Refunds on the terminal?
  - Answer: Not in the MVP. They are recorded by hand.
  - Why: Support differs widely between providers.

## 25. Payment links

**Approved:** no

- **D25.1** · needs you · Which gateway, and do you have an account?
  - Suggested: Paystack, in test mode until you go live. Each business uses its own Paystack account and keys.
  - Why: Money then goes straight to the shop and never through you. You must create the test account and give the keys through a private card.
  - Answer:
- **D25.2** · needs you · Who pays the gateway's fee?
  - Suggested: The business. The customer pays exactly the order balance.
  - Why: Passing it on changes the amount and may need to be shown on the receipt.
  - Answer:
- **D25.3** · safe default · How is a payment confirmed?
  - Answer: By the gateway's signed message, checked again with a request to the gateway. A timed job also asks about open links, for servers the gateway cannot reach.
  - Why: A shop network server has no public address, and messages get lost.
- **D25.4** · safe default · The amount changes, or the link is paid twice?
  - Answer: One open link per order for the exact balance. A changed balance cancels it and makes a new one. An extra or late payment is recorded as unmatched and flagged for a manager, never dropped.
  - Why: Real money must always show up somewhere.
- **D25.5** · safe default · How long does a link live, and how is it sent?
  - Answer: 72 hours. Staff copy it, show it as a QR code, or send it by the feature 28 sender once that exists.
  - Why: Works on the first day without an SMS provider.

## 26. Laundry intake

**Approved:** no

- **D26.1** · needs you · How do your laundries price: per item type, per kg, or both, and is there a minimum charge?
  - Suggested: Both, chosen per service, with an optional minimum charge per order.
  - Why: You know the shops. This shapes the whole intake screen.
  - Answer:
- **D26.2** · needs you · Is a deposit required at intake?
  - Suggested: Optional by default. The owner can set a minimum percent, and a manager can waive it.
  - Why: A business rule that differs per shop.
  - Answer:
- **D26.3** · needs you · Which label printer and label size should tags support first?
  - Suggested: Tags on the normal receipt printer first, one per item, cut apart. A real label printer follows when a shop names one.
  - Why: Needs hardware you can test. Wash proof tags need special paper in any case.
  - Answer:
- **D26.4** · safe default · What does a tag say, and how is it unique offline?
  - Answer: Till code, a counter of that till, and the item's place in the order, such as `T01-0042-3`, with a barcode, the customer's first name and the due date.
  - Why: Unique per branch without asking the server.
- **D26.5** · safe default · Express and delivery?
  - Answer: Express is a percent or fixed extra set by the owner and brings the due date forward. Delivery is a fixed fee with an address on the order. No drivers or routes.
  - Why: Uses the charge steps from spec 0006.
- **D26.6** · safe default · Item details?
  - Answer: Colour, brand and condition from short lists plus a note. No photos in the MVP.
  - Why: Quick at the counter. Photos are heavy to sync.
- **D26.7** · safe default · Tracking and collection (feature 27, which has no design step of its own)?
  - Answer: Status is per item, and the order follows its slowest item. Due lists use the branch time zone. Collection is found by tag, phone or order number, allows part of an order to leave, and is blocked while money is owed, unless a manager waives it with a reason. This spec covers feature 27 too.
  - Why: The flow and the waiver exist since spec 0007.
- **D26.8** · needs you · What happens to clothes nobody collects?
  - Suggested: Show an "uncollected" list after 30 days and print your terms on the claim slip. The system never discards or sells anything by itself.
  - Why: The terms are a legal text that you should supply.
  - Answer:

## 28. Customer notifications

**Approved:** no

- **D28.1** · needs you · SMS or WhatsApp first, and with which provider?
  - Suggested: SMS through Termii, with each business using its own account.
  - Why: SMS reaches every phone. WhatsApp needs a verified business and approved message texts. You must open the account and register a sender name, which can take days.
  - Answer:
- **D28.2** · safe default · When is it sent?
  - Answer: Once per order, when the whole order becomes ready, between 08:00 and 20:00 branch time. Going back to processing and ready again does not send a second one, but staff can resend by hand.
  - Why: The done line says one notice.
- **D28.3** · needs you · Do customers have to agree before they get a ready notice?
  - Suggested: Staff tell them at intake and can untick it. It is on by default for ready notices, because they are about the customer's own order, and there are no marketing messages at all.
  - Why: A data protection question. Confirm it with whoever advises you on the law.
  - Answer:
- **D28.4** · safe default · What does the message say?
  - Answer: Shop name, order number, amount due and branch, from a template the owner can edit, kept to one SMS where possible. No list of items.
  - Why: Cheaper and more private.
- **D28.5** · safe default · Failures and cost control?
  - Answer: 5 tries through the job queue, then visible on the order and the jobs page. A daily limit per business, 200 by default.
  - Why: A bug must not burn a shop's SMS balance.

## 29. Tables & order entry

**Approved:** no

- **D29.1** · needs you · Must restaurant tills keep taking table orders when the server cannot be reached?
  - Suggested: Yes for the till that opened the table. Other tills see it as last known and cannot change it until the network is back.
  - Why: Follows spec 0008, where taking over an order needs the network. Restaurants with several tills will notice, and a server on the premises avoids it.
  - Answer:
- **D29.2** · safe default · The floor plan?
  - Answer: Areas with tables that have a name, seats and a position on a simple grid, edited in the dashboard. No free drawing.
  - Why: Enough to find a table quickly.
- **D29.3** · safe default · Order types?
  - Answer: Table and takeaway. No reservations, delivery or ordering by QR code.
  - Why: The scope names tables and open tabs only.
- **D29.4** · safe default · How do modifiers behave?
  - Answer: Required groups must be filled before the item is added. Extra prices add to the line. Free text goes in the item note.
  - Why: Uses the modifier tables and pricing as they are.
- **D29.5** · safe default · Courses?
  - Answer: Starter, main, dessert and drinks, changeable by the owner. Items are sent to the kitchen per course or all at once.
  - Why: Simple, and the kitchen screen can group by it.
- **D29.6** · safe default · Who may use a table?
  - Answer: Any server in the branch, and the order keeps who opened it and who added each item.
  - Why: Staff cover for each other.

## 30. Kitchen display

**Approved:** no

- **D30.1** · needs you · How should the kitchen work without internet when the server is on a VPS?
  - Suggested: It does not. Restaurants that need this put the server on the premises, where everything runs on the local network. The kitchen screen then shows clearly when it loses the server, and tickets can print on a kitchen printer instead.
  - Why: The done line says "for on premises servers". Tills talking directly to screens is a large extra system.
  - Answer:
- **D30.2** · safe default · Stations?
  - Answer: Named stations per branch, such as kitchen and bar. A category goes to one station, and a product can override it. With none set up there is one kitchen.
  - Why: Small places need no setup.
- **D30.3** · safe default · What can the kitchen do?
  - Answer: Mark an item started and done, finish a whole ticket, and undo for 5 minutes. When all items are done the till shows the table as ready.
  - Why: Item level status is in the scope.
- **D30.4** · safe default · How does a screen connect?
  - Answer: It is paired like a till, as its own kind that cannot sell, and shows prices to nobody. It gets a short lived token for the live connection and falls back to asking every 5 seconds.
  - Why: Reuses pairing, and spec 0008 asked for the short lived token.
- **D30.5** · safe default · Changes after sending?
  - Answer: Added items make a new ticket. Voided items show struck through until the kitchen confirms them.
  - Why: A line that disappears silently gets cooked anyway.
- **D30.6** · safe default · Slow tickets?
  - Answer: Colour and an icon after 10 and 20 minutes, changeable, with a sound for new tickets.
  - Why: Colour alone fails the accessibility rule.

## 31. Bills: split, merge & tips

**Approved:** no

- **D31.1** · needs you · Is there a service charge, and is it taxed?
  - Suggested: Optional per branch, a percent, off by default, shown as its own line and taxed like the food. A manager can remove it.
  - Why: A business and tax rule. Confirm the tax with an accountant.
  - Answer:
- **D31.2** · needs you · Who gets the tips?
  - Suggested: Tips are recorded per server and reported per shift, kept out of sales and out of tax. Sharing them out happens outside the system.
  - Why: Staff pay is sensitive and differs per place.
  - Answer:
- **D31.3** · safe default · How does a split work?
  - Answer: By item or in equal shares up to 20. The order stays one, with several bills on it. The leftover smallest units go to the first bills, so the sum is exact.
  - Why: One order keeps the kitchen, the stock and the invoice simple.
- **D31.4** · safe default · Merge and move?
  - Answer: Moving changes the table. Merging moves all items into one order and closes the other as merged, with a trail. Neither works once a payment was made.
  - Why: Moving paid items between orders breaks the books.
- **D31.5** · safe default · Can part of a split be paid and the table stay open?
  - Answer: Yes. The table frees when the whole order is paid.
  - Why: Guests leave at different times.

## 32. Licensing

**Approved:** no

- **D32.1** · needs you · How do you sell it: what does a license limit, and for how long does it run?
  - Suggested: Modules, branches and tills are limited, and staff are not. Yearly, with an end date in the file.
  - Why: This is your price model.
  - Answer:
- **D32.2** · needs you · What happens when a license runs out?
  - Suggested: Warnings from 30 days before, then 14 days of grace, then read only: no new sales, while reading, reports and exports keep working. Open orders can still be finished and unsent sales still sync.
  - Why: The done line says read only. Stopping a shop from selling is a hard step, so you should choose the grace period.
  - Answer:
- **D32.3** · needs you · Who holds the signing key, and where?
  - Suggested: You, on your own machine with a passphrase and one offline copy. It never enters the repo, CI or a deployment. Autopilot uses a test key that release builds refuse.
  - Why: Whoever has the key can make licenses. Losing it means shipping a new version to every customer.
  - Answer:
- **D32.4** · safe default · How is a license checked?
  - Answer: An Ed25519 signature over a small file, checked with a public key built into the server and the till. No internet needed. A second public key can be added for a later change of key.
  - Why: Works on a shop network with no internet.
- **D32.5** · safe default · Can it be copied to another server?
  - Answer: It is tied to the business ID made at setup. A restored backup keeps working. Two servers with the same ID are not detected until the control plane exists.
  - Why: Tying it to hardware punishes honest customers when a server dies.
- **D32.6** · safe default · Someone sets the clock back?
  - Answer: The server remembers the latest time it has seen and uses that. A till goes by the server's word.
  - Why: Stops the simplest trick.

## 33. Backups & restore

**Approved:** no

- **D33.1** · needs you · Where does the off site copy go, and who pays for it?
  - Suggested: Any S3 compatible storage the business or you provide. It is optional, and the status page keeps warning while there is none.
  - Why: A backup on the same machine is lost with the machine.
  - Answer:
- **D33.2** · needs you · Who keeps the key that opens off site backups?
  - Suggested: Off site copies are always encrypted. The installer shows the recovery key once for the owner to store, and the owner may give you a copy.
  - Why: If only the server has it, a dead server makes the backups useless. If you hold it, you can read every customer's data.
  - Answer:
- **D33.3** · safe default · How often, and how long are they kept?
  - Answer: Every night at 02:00 business time and before each update. Kept 7 days, 4 weeks and 6 months.
  - Why: Tills also resend 30 days of sales after a restore, which covers the gap.
- **D33.4** · safe default · What is in a backup?
  - Answer: The database and uploaded files. Not exports, and not the `.env` file, whose keys the restore script asks for.
  - Why: Settled in spec 0001. Keys next to the data would defeat the encryption.
- **D33.5** · safe default · How do we know it works?
  - Answer: Every backup is checked for being readable. CI runs a full restore on an empty server and compares orders and totals. The restore script sets a new `pull_epoch` and reminds the owner to revoke tills again.
  - Why: Specs 0003 and 0008 hand these steps to this feature.

## 34. Updates & rollback

**Approved:** no

- **D34.1** · needs you · Who decides when a shop updates?
  - Suggested: You run the update command on the server, agreed with the owner. The dashboard only shows that a new version exists.
  - Why: The control plane that would do it remotely comes later.
  - Answer:
- **D34.2** · needs you · Who holds the key that signs till updates?
  - Suggested: A Tauri update key in the CI secrets of the repo, with an offline copy kept by you.
  - Why: Tills only accept updates signed with it. Losing it means installing every till again by hand.
  - Answer:
- **D34.3** · safe default · How does a till update?
  - Answer: It asks its own server for the version to run, downloads it in the background, and installs it when nobody is logged in and no sale is open, or when a manager says so.
  - Why: The till must match its server, not the newest release.
- **D34.4** · safe default · A till too old to sync?
  - Answer: It keeps selling, keeps its unsent sales through the update, and sends them afterwards. The server serves the update to such a till even while it refuses its sync.
  - Why: Spec 0008 asks for a way out of this state.
- **D34.5** · safe default · Rollback?
  - Answer: Go back to the previous images when the new ones are not healthy in 5 minutes. Data is restored from the backup only when the previous version cannot run on the changed database, and only after a person confirms.
  - Why: Spec 0001: restoring data loses the sales made since. This narrows the "and data" in the done line on purpose.
- **D34.6** · safe default · Can versions be skipped?
  - Answer: Yes within one major version. A migration that must not be skipped marks its release as a required stop.
  - Why: Some shops update rarely, and expand then contract needs an order.

## 35. Data protection (NDPR)

**Approved:** no

- **D35.1** · needs you · Who checks the legal side?
  - Suggested: Build the tools below, and have a Nigerian data protection adviser review them against the Nigeria Data Protection Act 2023 before the first pilot. The product does not claim to be compliant until then.
  - Why: Claude can build the mechanics but cannot give legal sign off.
  - Answer:
- **D35.2** · needs you · How long is customer data kept without any activity?
  - Suggested: 24 months after the last order, then the dashboard proposes anonymising and the owner confirms. Changeable per business.
  - Why: The law asks for a limit but the length is a judgment. Order records stay for tax.
  - Answer:
- **D35.3** · safe default · What does deleting a customer do?
  - Answer: It empties the name, phone, email, note and addresses, and keeps orders and amounts under "Erased customer". Customers with store credit or an open order must be settled first.
  - Why: The done line: orders kept, anonymised.
- **D35.4** · safe default · What about free text, tills and backups?
  - Answer: Notes on their orders are emptied, and status reasons get a redaction path that leaves a mark. Tills drop the data at their next sync. Backups lose it when they expire, and a restore erases again from a list of erased IDs.
  - Why: Specs 0007 and 0008 left these open.
- **D35.5** · safe default · What does an export look like?
  - Answer: One JSON file and one readable PDF with the customer's details, orders, credit and messages, made by a job, for owners only.
  - Why: Readable for a person and usable by a machine.
- **D35.6** · safe default · Consent?
  - Answer: Stored per purpose with who, when and how, and never overwritten. Feature 28 reads it before each message.
  - Why: Consent that cannot be shown is worth little.

## 36. Tax & e-invoicing readiness

**Approved:** no

- **D36.1** · needs you · Which tax details must a receipt show, and do your first customers have to send e-invoices?
  - Suggested: Show the business name, address, tax ID, VAT per rate, and the invoice number once known. Build only the place where an e-invoicing service plugs in, with a test one behind it. Confirm with an accountant what applies from 2026.
  - Why: Nigerian tax rules changed recently and depend on company size. A wrong guess here is costly.
  - Answer:
- **D36.2** · needs you · Do returns get their own number series?
  - Suggested: Yes, a credit note series per branch, each naming the invoice it corrects.
  - Why: Usual practice, and the schema allows it. The accountant should confirm it.
  - Answer:
- **D36.3** · safe default · An offline receipt has no invoice number yet. What does it show?
  - Answer: The order number, and the words "Invoice number follows". The dashboard and later reprints show the invoice number.
  - Why: A gapless number can only come from the server.
- **D36.4** · safe default · Can numbers restart each year?
  - Answer: No, one running series per branch.
  - Why: The counters work this way today, and it cannot leave gaps.
- **D36.5** · safe default · Business customers?
  - Answer: An optional company name and tax ID on the customer, printed when present.
  - Why: Companies ask for it, and e-invoicing needs it.
- **D36.6** · safe default · Sending to an e-invoicing service later?
  - Answer: Completed orders go into a submissions table with a status through the job queue, switched off by default. A failure never blocks a sale.
  - Why: Same pattern as notifications.

## Across features

- **Approval at the till** works one way everywhere (D14.1): voids, refunds, big discounts, paid out, deposit waivers and releasing unpaid laundry.
- **Offline rule:** a till may do offline whatever it can undo or the server can flag. Spending or issuing store credit and taking over another till's order need the network.
- **The server never drops a record of money.** What does not fit becomes a conflict for feature 45.
- **Outside accounts belong to the business,** not to the vendor: payment gateway, SMS and off site storage (D25.1, D28.1, D33.1).
- **Keys and accounts:** autopilot builds against test doubles and official documentation. It never claims an outside provider works before it was tried with real test keys or a real device.
- **Text for customers** (terms, privacy notice, receipt wording) comes from the owner or an adviser. Autopilot writes placeholders and marks them.
- **Order of building:** feature 13 shows backup and queue panels as "not set up yet" until features 33 and 21 land. Feature 25 sends links by hand until feature 28 lands. Feature 28 stores consent in the shape D35.6 describes.
