-- Spec 0003, slice 4: the order key guard (AC-20).
-- id, till_id and order_seq are the only key columns left on orders. Changing one would be a key update,
-- which takes FOR UPDATE on the order and deadlocks with concurrent payment inserts, so it is refused.

-- guard_order_keys: an order's id, till_id and order_seq never change after insert.
CREATE FUNCTION guard_order_keys() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.till_id IS DISTINCT FROM OLD.till_id
     OR NEW.order_seq IS DISTINCT FROM OLD.order_seq THEN
    RAISE EXCEPTION 'stackpos: order_key_immutable';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER guard_order_keys BEFORE UPDATE OF id, till_id, order_seq ON orders FOR EACH ROW EXECUTE FUNCTION guard_order_keys();
--> statement-breakpoint

SELECT stackpos_apply_conventions();
