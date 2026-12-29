-- Printing receipts and opening the cash drawer (spec 0010).

-- How this till prints. One row, or none while no printer is set up. Never synced.
CREATE TABLE printer_settings (
  one INTEGER PRIMARY KEY CHECK (one = 1),
  connection TEXT NOT NULL,
  system_name TEXT,
  host TEXT,
  port INTEGER CHECK (port BETWEEN 1 AND 65535),
  serial_port TEXT,
  baud INTEGER CHECK (baud IN (9600, 19200, 38400, 57600, 115200)),
  dots INTEGER NOT NULL CHECK (dots IN (576, 512, 384)),
  mode TEXT NOT NULL CHECK (mode IN ('picture', 'text')),
  cutter INTEGER NOT NULL CHECK (cutter IN (0, 1)),
  drawer TEXT NOT NULL CHECK (drawer IN ('none', 'pin2', 'pin5')),
  auto_print INTEGER NOT NULL CHECK (auto_print IN (0, 1)),
  -- Exactly the columns of the chosen connection are set.
  CHECK (connection IN ('system', 'network', 'serial')),
  CHECK ((connection = 'system') = (system_name IS NOT NULL)),
  CHECK ((connection = 'network') = (host IS NOT NULL) AND (connection = 'network') = (port IS NOT NULL)),
  CHECK ((connection = 'serial') = (serial_port IS NOT NULL) AND (connection = 'serial') = (baud IS NOT NULL))
) STRICT;

-- What happened on paper for an order. Not part of the order's rows: every sync deletes those and writes them again.
CREATE TABLE order_prints (
  order_id TEXT PRIMARY KEY,
  drawer_opened_at TEXT,
  first_printed_at TEXT
) STRICT, WITHOUT ROWID;

-- What an event is about. Until now it was always an order.
ALTER TABLE outbox ADD COLUMN entity TEXT NOT NULL DEFAULT 'order';
