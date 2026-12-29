# Operations & compliance (Slices 2 and 8)

Prove the install path early (Slice 2), then make a deployment safe to hand to a real business (Slice 8). Back to [index](index.md).

## Slice 2: Install on a real server

### 12. Deployment bundle & installer · needs a decision
A per business bundle (API, worker, dashboard, database, HTTPS proxy) with an install script, plus signed desktop installers built in CI.
**Done when:** a clean Ubuntu VPS goes from the install script to a working deployment with HTTPS and the setup wizard URL; a desktop installer from CI pairs with it; control plane code is never in the bundle.
- [ ] Design it (spec): `/architect deployment bundle & installer`

### 13. Error reporting & health · needs a decision
Structured logs, health endpoints, error and crash reporting for API, worker and desktop, and a status page in the dashboard (version, last backup, queue, connected devices).
**Done when:** an unhandled error in any service or a desktop crash is reported with no customer personal data; the status page shows live values.
- [ ] Design it (spec): `/architect error reporting & health`

## Slice 8: Ready for a pilot

### 32. Licensing · needs a decision · GA
A signed license file per business (modules, max branches, max devices, expiry), checked on startup, issued for now by a local CLI.
**Done when:** a tampered license is rejected; unlicensed modules do not load; branch and device limits are enforced; an expired license goes read only with no data loss.
- [ ] Design it (spec): `/architect licensing`

### 33. Backups & restore · needs a decision · GA
Nightly database backups with retention, an optional off site copy, and a tested restore script.
**Done when:** a backup runs nightly and its status shows on the status page; a restore drill on a fresh server brings back the business with all orders.
- [ ] Design it (spec): `/architect backups & restore`

### 34. Updates & rollback · needs a decision · GA
Update a deployment to a pinned version with backup, migrate, restart, and automatic rollback; desktop tills update through the app updater.
**Done when:** an update to a good version succeeds; a deliberately broken version rolls back to the previous images and data; tills update to the business's version, not just the latest.
- [ ] Design it (spec): `/architect updates & rollback`

### 35. Data protection (NDPR) · needs a decision · GA
Handle customer personal data under Nigerian data protection rules: consent for messages, retention, export and delete on request, personal data kept out of logs and diagnostics.
**Done when:** a customer's data can be exported and deleted (orders kept, anonymised); notifications respect consent; logs and error reports carry no personal data.
- [ ] Design it (spec): `/architect data protection (NDPR)`

### 36. Tax & e-invoicing readiness · needs a decision
Receipts and order records ready for Nigerian tax rules (VAT display, invoice numbering, room for an e-invoicing submission hook) without a rewrite.
**Done when:** receipts show the tax breakdown the rules ask for; invoice numbers are unique and gapless per branch; an e-invoicing provider could be plugged in behind an interface.
- [ ] Design it (spec): `/architect tax & e-invoicing readiness`

### 37. Install & operator docs
Docs site covering install, setup wizard, pairing devices, printers, each vertical's daily workflow, backups and updates.
**Done when:** the docs build as static output and cover a full install to first sale walkthrough for each vertical.
- [ ] Build it: `/develop install & operator docs`
- [ ] Verify it: `/check verify install & operator docs`
