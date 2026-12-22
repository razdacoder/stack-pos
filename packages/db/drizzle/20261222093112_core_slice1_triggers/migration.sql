-- Spec 0003: the convention triggers and the slice 1 storage integrity triggers.
-- Every raised error is SQLSTATE P0001 with a message starting `stackpos:`.

-- touch_row: BEFORE INSERT OR UPDATE. On insert of a pullable row it stamps row_version with the writing
-- transaction, whatever the writer sent. On an update that changes nothing it returns early, so updated_at and
-- row_version stay as they were; otherwise it sets updated_at (and row_version on pullable tables).
-- Argument 'pullable' marks a table that carries row_version.
CREATE FUNCTION touch_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF TG_NARGS > 0 AND TG_ARGV[0] = 'pullable' THEN
      NEW.row_version := pg_current_xact_id();
    END IF;
    RETURN NEW;
  END IF;
  IF NEW IS NOT DISTINCT FROM OLD THEN
    RETURN NEW;
  END IF;
  NEW.updated_at := now();
  IF TG_NARGS > 0 AND TG_ARGV[0] = 'pullable' THEN
    NEW.row_version := pg_current_xact_id();
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- forbid_delete: pullable tables are never deleted (a till would never learn of it). Archive or void instead.
CREATE FUNCTION forbid_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stackpos: delete_forbidden on %', TG_TABLE_NAME;
END;
$$;
--> statement-breakpoint

-- forbid_mutation: append only tables reject UPDATE and DELETE. Corrections are new rows.
CREATE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stackpos: append_only % on %', TG_OP, TG_TABLE_NAME;
END;
$$;
--> statement-breakpoint

-- forbid_truncate: statement level twin of forbid_mutation.
CREATE FUNCTION forbid_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'stackpos: append_only TRUNCATE on %', TG_TABLE_NAME;
END;
$$;
--> statement-breakpoint

-- stackpos_make_append_only: attaches the append only guards to one table (idempotent).
CREATE FUNCTION stackpos_make_append_only(target regclass) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = target AND tgname = 'forbid_mutation') THEN
    EXECUTE format('CREATE TRIGGER forbid_mutation BEFORE UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION forbid_mutation()', target);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = target AND tgname = 'forbid_truncate') THEN
    EXECUTE format('CREATE TRIGGER forbid_truncate BEFORE TRUNCATE ON %s FOR EACH STATEMENT EXECUTE FUNCTION forbid_truncate()', target);
  END IF;
END;
$$;
--> statement-breakpoint

-- stackpos_apply_conventions: run at the end of every custom migration (idempotent). It
--  1. attaches touch_row to every public table with updated_at (with 'pullable' when it has row_version),
--  2. attaches forbid_delete to every public table with row_version,
--  3. makes every public foreign key DEFERRABLE INITIALLY IMMEDIATE (Drizzle cannot emit DEFERRABLE).
-- The schema sweep tests fail if any table or foreign key is left out.
CREATE FUNCTION stackpos_apply_conventions() RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  rel record;
  con record;
BEGIN
  FOR rel IN
    SELECT c.oid::regclass AS target,
           EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'row_version' AND NOT a.attisdropped) AS pullable,
           EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'updated_at' AND NOT a.attisdropped) AS updatable
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  LOOP
    IF rel.updatable AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = rel.target AND tgname = 'touch_row') THEN
      IF rel.pullable THEN
        EXECUTE format('CREATE TRIGGER touch_row BEFORE INSERT OR UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION touch_row(%L)', rel.target, 'pullable');
      ELSE
        EXECUTE format('CREATE TRIGGER touch_row BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION touch_row()', rel.target);
      END IF;
    END IF;
    IF rel.pullable AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = rel.target AND tgname = 'forbid_delete') THEN
      EXECUTE format('CREATE TRIGGER forbid_delete BEFORE DELETE ON %s FOR EACH ROW EXECUTE FUNCTION forbid_delete()', rel.target);
    END IF;
  END LOOP;

  FOR con IN
    SELECT k.conrelid::regclass AS target, k.conname
    FROM pg_constraint k
    JOIN pg_namespace n ON n.oid = k.connamespace
    WHERE n.nspname = 'public' AND k.contype = 'f' AND NOT k.condeferrable
  LOOP
    EXECUTE format('ALTER TABLE %s ALTER CONSTRAINT %I DEFERRABLE INITIALLY IMMEDIATE', con.target, con.conname);
  END LOOP;
END;
$$;
--> statement-breakpoint

-- guard_currency_lock: once the first sale locks the currency, it can never change or unlock.
CREATE FUNCTION guard_currency_lock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.currency_locked_at IS NOT NULL AND (
       NEW.currency_code IS DISTINCT FROM OLD.currency_code
    OR NEW.currency_minor_unit_digits IS DISTINCT FROM OLD.currency_minor_unit_digits
    OR NEW.currency_locked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'stackpos: currency_locked';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER guard_currency_lock BEFORE UPDATE ON business FOR EACH ROW EXECUTE FUNCTION guard_currency_lock();
--> statement-breakpoint

-- create_invoice_counter: every branch starts with its `sale` series at 1.
CREATE FUNCTION create_invoice_counter() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO invoice_counters (branch_id, series) VALUES (NEW.id, 'sale');
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER create_invoice_counter AFTER INSERT ON branches FOR EACH ROW EXECUTE FUNCTION create_invoice_counter();
--> statement-breakpoint

-- recompute_paid_total: orders.paid_total = sum of the order's succeeded payments. It locks the order row first,
-- then sums in a separate statement, so under READ COMMITTED a concurrent payment's commit is always seen.
-- FOR NO KEY UPDATE, not FOR UPDATE: each payment insert already holds FOR KEY SHARE on its order (the foreign
-- key check), and FOR UPDATE conflicts with that, so two concurrent payments would deadlock.
-- A constraint trigger (DEFERRABLE INITIALLY IMMEDIATE), so a sync batch running SET CONSTRAINTS ALL DEFERRED can
-- insert a payment before its order and still get the right total at commit.
CREATE FUNCTION recompute_paid_total() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM orders WHERE id = NEW.order_id FOR NO KEY UPDATE;
  UPDATE orders
     SET paid_total = (
       SELECT coalesce(sum(p.amount), 0) FROM payments p WHERE p.order_id = NEW.order_id AND p.status = 'succeeded'
     )
   WHERE id = NEW.order_id;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER recompute_paid_total AFTER INSERT OR UPDATE OF status, amount ON payments
  DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION recompute_paid_total();
--> statement-breakpoint

-- guard_payment_order: a payment never moves to another order.
CREATE FUNCTION guard_payment_order() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.order_id IS DISTINCT FROM OLD.order_id THEN
    RAISE EXCEPTION 'stackpos: payment_order_immutable';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER guard_payment_order BEFORE UPDATE OF order_id ON payments FOR EACH ROW EXECUTE FUNCTION guard_payment_order();
--> statement-breakpoint

SELECT stackpos_make_append_only('audit_log');
--> statement-breakpoint
SELECT stackpos_make_append_only('order_status_events');
--> statement-breakpoint
SELECT stackpos_apply_conventions();
