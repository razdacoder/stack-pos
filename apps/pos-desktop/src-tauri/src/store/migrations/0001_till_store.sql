-- The till's own copy of what the server sent (spec 0008, *Data model sketch*). Same table and column names as the
-- server's, minus created_at, updated_at and row_version. A new column goes here in a new migration and in
-- ../tables.rs; a test fails when the two, or the contracts, differ.

CREATE TABLE business (
  brand_accent TEXT,
  currency_code TEXT NOT NULL,
  currency_locked_at TEXT,
  currency_minor_unit_digits INTEGER NOT NULL,
  id TEXT NOT NULL,
  locale TEXT NOT NULL,
  logo_height INTEGER,
  logo_key TEXT,
  logo_mime TEXT,
  logo_size_bytes INTEGER,
  logo_width INTEGER,
  name TEXT NOT NULL,
  primary_module TEXT NOT NULL,
  pull_epoch TEXT NOT NULL,
  singleton INTEGER NOT NULL,
  timezone TEXT NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE branches (
  address TEXT,
  archived_at TEXT,
  code TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone_number TEXT,
  receipt_footer TEXT,
  timezone TEXT,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE module_settings (
  branch_id TEXT,
  enabled INTEGER NOT NULL,
  id TEXT NOT NULL,
  module TEXT NOT NULL,
  settings TEXT,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE roles (
  archived_at TEXT,
  id TEXT NOT NULL,
  is_system INTEGER NOT NULL,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  permissions TEXT,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE users (
  archived_at TEXT,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  pin_hash TEXT,
  role_id TEXT NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE user_branches (
  branch_id TEXT NOT NULL,
  removed_at TEXT,
  user_id TEXT NOT NULL,
  PRIMARY KEY (user_id, branch_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE categories (
  archived_at TEXT,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE products (
  archived_at TEXT,
  category_id TEXT,
  description TEXT,
  id TEXT NOT NULL,
  module TEXT,
  name TEXT NOT NULL,
  track_stock INTEGER NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE variants (
  archived_at TEXT,
  barcode TEXT,
  cost_price INTEGER,
  id TEXT NOT NULL,
  is_default INTEGER NOT NULL,
  name TEXT,
  price INTEGER NOT NULL,
  product_id TEXT NOT NULL,
  sku TEXT,
  sort_order INTEGER NOT NULL,
  unit TEXT NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE branch_variants (
  available INTEGER NOT NULL,
  branch_id TEXT NOT NULL,
  price_override INTEGER,
  removed_at TEXT,
  variant_id TEXT NOT NULL,
  PRIMARY KEY (branch_id, variant_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE tax_rates (
  archived_at TEXT,
  id TEXT NOT NULL,
  inclusive INTEGER NOT NULL,
  name TEXT NOT NULL,
  rate_bp INTEGER NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE product_tax_rates (
  product_id TEXT NOT NULL,
  removed_at TEXT,
  tax_rate_id TEXT NOT NULL,
  PRIMARY KEY (product_id, tax_rate_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE modifier_groups (
  archived_at TEXT,
  id TEXT NOT NULL,
  max_select INTEGER,
  min_select INTEGER NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE modifiers (
  archived_at TEXT,
  group_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  price INTEGER NOT NULL,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE product_modifier_groups (
  group_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  removed_at TEXT,
  sort_order INTEGER NOT NULL,
  PRIMARY KEY (product_id, group_id)
) STRICT, WITHOUT ROWID;

CREATE TABLE discounts (
  archived_at TEXT,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  requires_approval INTEGER NOT NULL,
  scope TEXT NOT NULL,
  value INTEGER NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE payment_providers (
  archived_at TEXT,
  config TEXT,
  enabled INTEGER NOT NULL,
  id TEXT NOT NULL,
  key TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE customers (
  credit_balance INTEGER NOT NULL,
  email TEXT,
  erased_at TEXT,
  id TEXT NOT NULL,
  merged_into_id TEXT,
  name TEXT,
  note TEXT,
  notify_opt_in INTEGER NOT NULL,
  phone_e164 TEXT,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE orders (
  branch_id TEXT NOT NULL,
  business_date TEXT,
  completed_at TEXT,
  customer_id TEXT,
  discount_total INTEGER NOT NULL,
  held_by_till_id TEXT,
  id TEXT NOT NULL,
  invoice_no INTEGER,
  invoice_series TEXT,
  kind TEXT NOT NULL,
  module TEXT NOT NULL,
  note TEXT,
  occurred_at TEXT NOT NULL,
  order_seq INTEGER NOT NULL,
  original_order_id TEXT,
  paid_total INTEGER NOT NULL,
  pricing_version INTEGER NOT NULL,
  revision INTEGER NOT NULL,
  shift_id TEXT,
  status TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  tax_total INTEGER NOT NULL,
  till_code TEXT NOT NULL,
  till_id TEXT NOT NULL,
  total INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  voided_at TEXT,
  voided_by_user_id TEXT,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE order_items (
  category_id TEXT,
  charge_key TEXT,
  id TEXT NOT NULL,
  line_discount INTEGER NOT NULL,
  line_no INTEGER NOT NULL,
  line_subtotal INTEGER NOT NULL,
  line_tax INTEGER NOT NULL,
  line_total INTEGER NOT NULL,
  note TEXT,
  order_id TEXT NOT NULL,
  original_item_id TEXT,
  product_id TEXT,
  product_name TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL,
  sku TEXT,
  unit TEXT NOT NULL,
  unit_price INTEGER NOT NULL,
  variant_id TEXT,
  variant_name TEXT,
  voided_at TEXT,
  voided_by_user_id TEXT,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE order_item_modifiers (
  amount INTEGER NOT NULL,
  group_name TEXT NOT NULL,
  id TEXT NOT NULL,
  modifier_id TEXT NOT NULL,
  name TEXT NOT NULL,
  order_item_id TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL,
  removed_at TEXT,
  unit_price INTEGER NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE order_item_taxes (
  amount INTEGER NOT NULL,
  id TEXT NOT NULL,
  inclusive INTEGER NOT NULL,
  name TEXT NOT NULL,
  order_item_id TEXT NOT NULL,
  rate_bp INTEGER NOT NULL,
  removed_at TEXT,
  tax_rate_id TEXT NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE order_discounts (
  amount INTEGER NOT NULL,
  approved_by_user_id TEXT,
  discount_id TEXT,
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_item_id TEXT,
  position INTEGER NOT NULL,
  removed_at TEXT,
  value INTEGER NOT NULL,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE TABLE payments (
  amount INTEGER NOT NULL,
  approved_by_user_id TEXT,
  change_given INTEGER,
  id TEXT NOT NULL,
  manual_ref TEXT,
  method TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  order_id TEXT NOT NULL,
  provider_id TEXT,
  provider_ref TEXT,
  refund_of_payment_id TEXT,
  shift_id TEXT,
  status TEXT NOT NULL,
  tendered INTEGER,
  till_id TEXT,
  user_id TEXT,
  PRIMARY KEY (id)
) STRICT, WITHOUT ROWID;

CREATE INDEX orders_newest ON orders (branch_id, occurred_at);
CREATE INDEX order_items_order ON order_items (order_id);
CREATE INDEX order_item_modifiers_item ON order_item_modifiers (order_item_id);
CREATE INDEX order_item_taxes_item ON order_item_taxes (order_item_id);
CREATE INDEX order_discounts_order ON order_discounts (order_id);
CREATE INDEX payments_order ON payments (order_id);

-- Who this till is. One row, or none.
CREATE TABLE till_identity (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  till_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  server_url TEXT NOT NULL,
  paired_at TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('active', 'revoked'))
) STRICT;

-- Who this machine was before, while any of that till's events is still in the outbox.
CREATE TABLE previous_tills (
  till_id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  token TEXT NOT NULL
) STRICT;

CREATE TABLE sync_state (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  cursor TEXT,
  epoch TEXT,
  pull_schema TEXT,
  last_push_at TEXT,
  last_pull_at TEXT,
  drift_ms INTEGER,
  block TEXT,
  last_error TEXT,
  app_version TEXT
) STRICT;
INSERT INTO sync_state (one) VALUES (1);

CREATE TABLE counters (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  next_order_seq INTEGER NOT NULL,
  next_event_seq INTEGER NOT NULL
) STRICT;
INSERT INTO counters (one, next_order_seq, next_event_seq) VALUES (1, 1, 1);

CREATE TABLE outbox (
  seq INTEGER PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  till_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('queued', 'confirmed', 'stuck')),
  outcome TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  recorded_at TEXT NOT NULL,
  confirmed_at TEXT
) STRICT;
CREATE INDEX outbox_entity ON outbox (entity_id, state);
CREATE INDEX outbox_unsent ON outbox (state, seq) WHERE state <> 'confirmed';
CREATE INDEX outbox_till ON outbox (till_id);
-- Pruning looks for the oldest of each.
CREATE INDEX outbox_confirmed ON outbox (confirmed_at) WHERE state = 'confirmed';
CREATE INDEX orders_closed ON orders (coalesce(completed_at, voided_at));

-- Orders whose server version the till still has to fetch.
CREATE TABLE refresh_orders (order_id TEXT PRIMARY KEY) STRICT;

CREATE TABLE logo_cache (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  logo_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bytes BLOB NOT NULL
) STRICT;
