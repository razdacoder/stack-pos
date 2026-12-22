-- Spec 0003 slice 2: the ledger cache triggers, the append only guards on the new ledgers, and the conventions
-- (touch_row, forbid_delete, deferrable foreign keys) on every new table.

-- apply_stock_movement: stock_levels.on_hand_milli = sum of the ledger, in the same transaction. The upsert is safe
-- under concurrency and creates the level row on the first movement. It never looks at products.track_stock.
CREATE FUNCTION apply_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO stock_levels AS l (branch_id, variant_id, on_hand_milli)
  VALUES (NEW.branch_id, NEW.variant_id, NEW.delta_milli)
  ON CONFLICT (branch_id, variant_id) DO UPDATE SET on_hand_milli = l.on_hand_milli + EXCLUDED.on_hand_milli;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER apply_stock_movement AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION apply_stock_movement();
--> statement-breakpoint

-- apply_credit_entry: customers.credit_balance = sum of the credit ledger, in the same transaction. The UPDATE
-- re-reads the latest row under READ COMMITTED, so concurrent entries add up. A constraint trigger
-- (DEFERRABLE INITIALLY IMMEDIATE) so a deferred batch may insert the entry before its customer.
CREATE FUNCTION apply_credit_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE customers SET credit_balance = credit_balance + NEW.amount WHERE id = NEW.customer_id;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER apply_credit_entry AFTER INSERT ON store_credit_entries
  DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION apply_credit_entry();
--> statement-breakpoint

SELECT stackpos_make_append_only('stock_movements');
--> statement-breakpoint
SELECT stackpos_make_append_only('store_credit_entries');
--> statement-breakpoint
SELECT stackpos_make_append_only('cash_movements');
--> statement-breakpoint
SELECT stackpos_apply_conventions();
