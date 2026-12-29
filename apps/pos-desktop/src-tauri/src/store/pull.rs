//! Saving a download (spec 0008, *Saving it*): all of it in one transaction with its cursor, or none of it.

use std::collections::{BTreeSet, HashMap, HashSet};

use pos_types::ids::{OrderId, TillId};
use pos_types::open::PulledOrderState;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::Value;

use super::identity::{delete_orders_not_in, id};
use super::outbox::has_unconfirmed;
use super::tables::{self, JsonRow, ORDER_TABLES, PULL_SCHEMA, write_row};
use super::{Store, StoreError, now};

/// How long a closed order and its events stay on the till.
const KEEP_DAYS: &str = "-30 days";
/// The most orders one pull may ask for (`MAX_REFRESH_ORDERS` in packages/core).
const MAX_REFRESH: i64 = 500;
/// The most orders one pull prunes, so a till that was off for months never holds up a sale. The next one goes on.
const MAX_PRUNED: i64 = 500;

/// Who can log in depends on these.
const STAFF_TABLES: [&str; 3] = ["users", "roles", "user_branches"];
/// What is for sale, and at what price, depends on these.
const CATALOG_TABLES: [&str; 5] = [
    "products",
    "variants",
    "branch_variants",
    "tax_rates",
    "product_tax_rates",
];

/// Where a pull starts.
#[derive(Debug, Clone, Default)]
pub struct PullStart {
    /// The till that asked. A download for another till, or one switched off meanwhile, is thrown away.
    pub till: Option<TillId>,
    pub cursor: Option<String>,
    pub epoch: Option<String>,
    pub refresh: Vec<OrderId>,
    /// The step the store was at. Orders touched later are not overwritten.
    pub step: u64,
}

/// A whole download, checked line by line, ready to save.
#[derive(Debug, Default)]
pub struct PulledChanges {
    pub epoch: String,
    pub full: bool,
    pub cursor: String,
    pub orders: Vec<(OrderId, PulledOrderState)>,
    /// Rows in the order they came, with their table.
    pub rows: Vec<(&'static str, JsonRow)>,
}

/// What a saved download changed, so the screens can follow.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
#[allow(clippy::struct_excessive_bools)]
pub struct Applied {
    pub modules: bool,
    pub branding: bool,
    pub orders: bool,
    /// Who can log in, or who is logged in.
    pub staff: bool,
    /// What is for sale, or its price.
    pub catalog: bool,
    /// Confirmed events went back in the queue, because the server was restored.
    pub resend: bool,
}

impl Store {
    /// What the next pull has to ask for.
    pub fn pull_start(&self) -> Result<PullStart, StoreError> {
        let (cursor, epoch) = self
            .conn
            .prepare_cached("SELECT cursor, epoch FROM sync_state")?
            .query_row([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        let mut statement = self.conn.prepare_cached(
            "SELECT order_id FROM refresh_orders
             WHERE order_id NOT IN (SELECT entity_id FROM outbox WHERE state <> 'confirmed')
             ORDER BY order_id LIMIT ?1",
        )?;
        let refresh = statement
            .query_map([MAX_REFRESH], |row| row.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?
            .iter()
            .map(|order| id(order))
            .collect::<Result<_, _>>()?;
        let till = self.identity()?.filter(|till| !till.revoked).map(|till| till.till_id);
        Ok(PullStart {
            till,
            cursor,
            epoch,
            refresh,
            step: self.step,
        })
    }

    /// An app update that mirrors more columns downloads everything again. Run when the store opens.
    pub(super) fn start_over_after_update(&self) -> Result<(), StoreError> {
        self.conn.execute(
            "UPDATE sync_state SET cursor = NULL WHERE pull_schema IS NOT ?1",
            [PULL_SCHEMA.as_str()],
        )?;
        Ok(())
    }

    /// Forgets the cursor, so the next pull brings everything.
    pub fn clear_cursor(&self) -> Result<(), StoreError> {
        self.conn.execute("UPDATE sync_state SET cursor = NULL", [])?;
        Ok(())
    }

    /// Asks for the server's version of an order with the next pull.
    pub fn refresh_order(&self, order: OrderId) -> Result<(), StoreError> {
        self.conn
            .prepare_cached("INSERT INTO refresh_orders (order_id) VALUES (?1) ON CONFLICT DO NOTHING")?
            .execute([order.to_string()])?;
        Ok(())
    }

    /// Does the till still wait for the server's version of this order?
    pub fn awaits_refresh(&self, order: OrderId) -> Result<bool, StoreError> {
        super::exists(
            &self.conn,
            "SELECT 1 FROM refresh_orders WHERE order_id = ?1",
            [order.to_string()],
        )
    }

    /// Orders that still have to be fetched and could be asked for now.
    pub fn has_refresh(&self) -> Result<bool, StoreError> {
        Ok(!self.pull_start()?.refresh.is_empty())
    }

    /// Saves a download that began at `start`.
    pub fn apply_pull(&mut self, start: &PullStart, pulled: &PulledChanges) -> Result<Applied, StoreError> {
        let still_us = self.identity()?.filter(|till| !till.revoked).map(|till| till.till_id);
        if start.till.is_none() || start.till != still_us {
            return Err(StoreError::rule("pull_outdated", "This download was for another till"));
        }
        let before = (self.module_state()?, self.branding_state()?);
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut applied = Applied::default();

        // First, so orders with kept events count as unsent below: the restored server has an older version of them.
        if start.epoch.as_ref().is_some_and(|epoch| *epoch != pulled.epoch) {
            let requeued = tx.execute(
                "UPDATE outbox SET state = 'queued', outcome = NULL, confirmed_at = NULL WHERE state = 'confirmed'",
                [],
            )?;
            applied.resend = requeued > 0;
        }

        if pulled.full {
            for table in tables::MIRROR.iter().filter(|t| !ORDER_TABLES.contains(&t.name)) {
                tx.execute(&format!("DELETE FROM {}", table.name), [])?;
            }
            delete_orders_not_in(
                &tx,
                "SELECT entity_id FROM outbox UNION SELECT order_id FROM refresh_orders",
            )?;
            applied.orders = true;
            applied.staff = true;
            applied.catalog = true;
        }

        let sent: HashSet<String> = pulled
            .orders
            .iter()
            .filter(|(_, state)| *state == PulledOrderState::Sent)
            .map(|(order, _)| order.to_string())
            .collect();
        let touched_since = |order: &str| self.activity.get(order).is_some_and(|step| *step > start.step);
        let mut judged: HashMap<String, bool> = HashMap::new();
        let mut may_write = |conn: &Connection, order: &str| -> Result<bool, StoreError> {
            if let Some(known) = judged.get(order) {
                return Ok(*known);
            }
            let waits = !sent.contains(order)
                && super::exists(conn, "SELECT 1 FROM refresh_orders WHERE order_id = ?1", [order])?;
            let ok = !waits && !touched_since(order) && !has_unconfirmed(conn, order)?;
            judged.insert(order.to_owned(), ok);
            Ok(ok)
        };

        let mut settled = BTreeSet::new();
        for (order, state) in &pulled.orders {
            let order = order.to_string();
            match state {
                PulledOrderState::Sent if may_write(&tx, &order)? => {
                    delete_order(&tx, &order)?;
                    applied.orders = true;
                    settled.insert(order);
                }
                PulledOrderState::Missing if !touched_since(&order) => {
                    settled.insert(order);
                }
                _ => {}
            }
        }

        let mut order_of_item: HashMap<&str, &str> = HashMap::new();
        for (table, row) in &pulled.rows {
            applied.staff |= STAFF_TABLES.contains(table);
            applied.catalog |= CATALOG_TABLES.contains(table);
            let order: Option<String> = match *table {
                "orders" => text_of(row, "id").map(str::to_owned),
                "order_items" => {
                    let order = text_of(row, "orderId");
                    if let (Some(item), Some(order)) = (text_of(row, "id"), order) {
                        order_of_item.insert(item, order);
                    }
                    order.map(str::to_owned)
                }
                "order_discounts" | "payments" => text_of(row, "orderId").map(str::to_owned),
                "order_item_modifiers" | "order_item_taxes" => {
                    let item = text_of(row, "orderItemId").unwrap_or_default();
                    match order_of_item.get(item) {
                        Some(order) => Some((*order).to_owned()),
                        None => tx
                            .prepare_cached("SELECT order_id FROM order_items WHERE id = ?1")?
                            .query_row([item], |row| row.get(0))
                            .optional()?,
                    }
                }
                _ => None,
            };
            if let Some(order) = order {
                if !may_write(&tx, &order)? {
                    continue;
                }
                applied.orders = true;
            }
            write_row(&tx, table, row)?;
        }

        for order in settled {
            tx.prepare_cached("DELETE FROM refresh_orders WHERE order_id = ?1")?
                .execute([order])?;
        }
        prune(&tx)?;
        tx.execute(
            "UPDATE sync_state SET cursor = ?1, epoch = ?2, pull_schema = ?3, last_pull_at = ?4",
            params![pulled.cursor, pulled.epoch, PULL_SCHEMA.as_str(), now()],
        )?;
        super::catalog::create_module_tables(&tx)?;
        tx.commit()?;

        applied.staff |= self.log_out_if_changed()?;
        applied.modules = before.0 != self.module_state()?;
        applied.branding = before.1 != self.branding_state()?;
        Ok(applied)
    }
}

fn text_of<'a>(row: &'a JsonRow, property: &str) -> Option<&'a str> {
    row.get(property).and_then(Value::as_str)
}

fn delete_order(conn: &Connection, order: &str) -> Result<(), StoreError> {
    for table in ORDER_TABLES {
        let of_order = match table {
            "orders" => "id = ?1",
            "order_item_modifiers" | "order_item_taxes" => {
                "order_item_id IN (SELECT id FROM order_items WHERE order_id = ?1)"
            }
            _ => "order_id = ?1",
        };
        conn.prepare_cached(&format!("DELETE FROM {table} WHERE {of_order}"))?
            .execute([order])?;
    }
    Ok(())
}

/// Drops closed orders and their events once both are 30 days old, and older identities nothing points at. Runs in
/// every pull, so it starts from the few that are old enough, through an index, and never walks the whole store.
fn prune(conn: &Connection) -> Result<(), StoreError> {
    let long_ago = format!("strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '{KEEP_DAYS}')");
    // Still needed: waiting for the server's version, or with an event that is unconfirmed or was confirmed lately.
    let not_needed = |order: &str| {
        format!(
            "{order} NOT IN (SELECT order_id FROM refresh_orders)
             AND NOT EXISTS (SELECT 1 FROM outbox e WHERE e.entity_id = {order}
                AND (e.state <> 'confirmed' OR e.confirmed_at >= {long_ago}))"
        )
    };
    let expired = conn
        .prepare_cached(&format!(
            "SELECT id FROM orders WHERE coalesce(completed_at, voided_at) < {long_ago} AND {} LIMIT {MAX_PRUNED}",
            not_needed("orders.id")
        ))?
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    for order in expired {
        delete_order(conn, &order)?;
        for table in ["outbox WHERE entity_id", "order_prints WHERE order_id"] {
            conn.prepare_cached(&format!("DELETE FROM {table} = ?1"))?
                .execute([&order])?;
        }
    }
    // What was printed outlives the order's rows, which every sync writes again, until nothing can bring it back.
    conn.prepare_cached(&format!(
        "DELETE FROM order_prints WHERE max(coalesce(drawer_opened_at, ''), coalesce(first_printed_at, '')) < {long_ago}
            AND NOT EXISTS (SELECT 1 FROM orders WHERE orders.id = order_prints.order_id)"
    ))?
    .execute([])?;
    // Events whose order is not here any more, such as one the server moved to another branch.
    conn.prepare_cached(&format!(
        "DELETE FROM outbox WHERE seq IN (
            SELECT o.seq FROM outbox o WHERE o.state = 'confirmed' AND o.confirmed_at < {long_ago}
               AND NOT EXISTS (SELECT 1 FROM orders WHERE orders.id = o.entity_id) AND {}
            LIMIT {MAX_PRUNED})",
        not_needed("o.entity_id")
    ))?
    .execute([])?;
    conn.execute(
        "DELETE FROM previous_tills WHERE till_id NOT IN (SELECT till_id FROM outbox)
           AND till_id NOT IN (SELECT till_id FROM till_identity)",
        [],
    )?;
    Ok(())
}
