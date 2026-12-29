# Laundry (Slice 6)

The laundry module on top of the working core. Back to [index](index.md).

### 26. Laundry intake · needs a decision
Intake flow at the till: customer, items with tag codes, colour, brand and condition notes, pricing per item type or per kg, deposit, express and delivery options, tag labels and claim slip printed.
**Done when:** a staff member takes in an order with a deposit, every item gets a tag unique per branch, and the tags and claim slip print; works offline.
- [ ] Design it (spec): `/architect laundry intake`

### 27. Laundry tracking & collection
Move orders through received, processing, ready and collected; lists for due today, overdue and ready for pickup; collection found by tag, phone or order number.
**Done when:** collection is blocked until the balance is paid unless a manager overrides; the overdue list is correct across timezones; the balance can be paid at collection.
- [ ] Build it: `/develop laundry tracking & collection`
- [ ] Verify it: `/check verify laundry tracking & collection`
- [ ] Test it: `/test laundry tracking & collection`

### 28. Customer notifications · needs a decision
A notification interface plus one SMS or WhatsApp provider, sending a ready for pickup notice to laundry customers.
**Done when:** marking an order ready sends one notice to the customer's phone; failures are retried and visible; customers who opted out get nothing.
- [ ] Design it (spec): `/architect customer notifications`
