# Restaurant (Slice 7)

The restaurant module and the kitchen display. Back to [index](index.md).

### 29. Tables & order entry · needs a decision
Floor plan with tables and areas, order entry with required and optional modifiers, item notes, courses, open tabs.
**Done when:** a server opens a table, adds items with modifiers and notes, and the table shows as occupied on every till.
- [ ] Design it (spec): `/architect tables & order entry`

### 30. Kitchen display · needs a decision
A kitchen mode of the desktop app showing live tickets with item level status, with a local network fallback for on premises servers.
**Done when:** send to kitchen shows the ticket on the kitchen screen within a second or two; marking items done updates the till; the kitchen screen keeps working on the local network without internet.
- [ ] Design it (spec): `/architect kitchen display`

### 31. Bills: split, merge & tips · needs a decision
Split a bill by item or equal share, merge or move tables, add tips, pay, free the table.
**Done when:** a bill split two ways sums exactly to the total in minor units; moving or merging tables keeps every item; paying in full frees the table; voiding after send to kitchen needs a manager.
- [ ] Design it (spec): `/architect bills: split, merge & tips`
