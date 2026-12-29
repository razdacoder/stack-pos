//! What printing needs from the store (spec 0010): the settings, what a receipt shows, which orders were printed or
//! opened the drawer already, and the records of a drawer opened without a sale.

use pos_types::ids::{DrawerOpeningId, OrderId, UserId};
use pos_types::sync::DrawerOpenedPayload;
use pos_types::tauri::{PrinterConnection, PrinterSettings, ReceiptFacts};
use pos_types::{DrawerPin, Timestamp};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde_json::{Value, json};

use super::identity::Identity;
use super::{Store, StoreError, exists, outbox, tables::read_rows};

/// How long after a sale its receipt and drawer still need nobody logged in.
const FRESH_SECONDS: u32 = 5 * 60;

const TILLS_MANAGE: &str = "tills.manage";
const DRAWER_OPEN: &str = "drawer.open";

/// What a finished sale does once by itself. Each has its own mark in `order_prints`.
#[derive(Clone, Copy)]
enum Once {
    OpenDrawer,
    PrintReceipt,
}

impl Once {
    const fn mark(self) -> &'static str {
        match self {
            Once::OpenDrawer => "drawer_opened_at",
            Once::PrintReceipt => "first_printed_at",
        }
    }
}

fn no_printer() -> StoreError {
    StoreError::rule("no_printer", "No printer is set up at this till")
}

impl Store {
    /// How this till prints, or `None` while no printer is set up.
    pub fn printer_settings(&self) -> Result<Option<PrinterSettings>, StoreError> {
        let found = self
            .conn
            .prepare_cached(
                "SELECT connection, system_name, host, port, serial_port, baud, dots, mode, cutter, drawer, auto_print
                 FROM printer_settings",
            )?
            .query_row([], |row| {
                let connection = match row.get::<_, String>(0)?.as_str() {
                    "system" => json!({ "type": "system", "name": row.get::<_, String>(1)? }),
                    "network" => json!({ "type": "network", "host": row.get::<_, String>(2)?,
                        "port": row.get::<_, i64>(3)? }),
                    _ => json!({ "type": "serial", "port": row.get::<_, String>(4)?, "baud": row.get::<_, i64>(5)? }),
                };
                Ok(json!({
                    "connection": connection,
                    "dots": row.get::<_, i64>(6)?,
                    "mode": row.get::<_, String>(7)?,
                    "cutter": row.get::<_, bool>(8)?,
                    "drawer": row.get::<_, String>(9)?,
                    "autoPrint": row.get::<_, bool>(10)?,
                }))
            })
            .optional()?;
        Ok(found.map(serde_json::from_value).transpose()?)
    }

    /// Keeps the settings. They have been checked, and the table checks them again.
    pub fn save_printer_settings(&self, settings: &PrinterSettings) -> Result<(), StoreError> {
        self.check_may_set_printer()?;
        let (mut system, mut host, mut port, mut serial, mut baud) = (None, None, None, None, None);
        let connection = match &settings.connection {
            PrinterConnection::System { name } => {
                system = Some(name);
                "system"
            }
            PrinterConnection::Network { host: to, port: at } => {
                (host, port) = (Some(to), Some(at.get()));
                "network"
            }
            PrinterConnection::Serial { port: at, baud: speed } => {
                (serial, baud) = (Some(at), Some(speed.get()));
                "serial"
            }
        };
        self.conn.execute(
            "INSERT OR REPLACE INTO printer_settings (one, connection, system_name, host, port, serial_port, baud, dots,
             mode, cutter, drawer, auto_print) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                connection,
                system,
                host,
                port,
                serial,
                baud,
                settings.dots.get(),
                settings.mode.to_string(),
                settings.cutter,
                settings.drawer.to_string(),
                settings.auto_print
            ],
        )?;
        Ok(())
    }

    /// Refuses unless the person logged in may change how this till prints.
    pub fn check_may_set_printer(&self) -> Result<(), StoreError> {
        self.working_till()?;
        self.check_may(TILLS_MANAGE).map(drop)
    }

    /// Refuses a switched off till, and when nobody is logged in.
    pub fn check_logged_in(&self) -> Result<(), StoreError> {
        self.working_till()?;
        self.seller().map(drop)
    }

    /// The settings for a test print of the saved printer. Anyone logged in may do it.
    pub fn printer_for_test(&self) -> Result<PrinterSettings, StoreError> {
        self.check_logged_in()?;
        self.printer_settings()?.ok_or_else(no_printer)
    }

    /// The settings to print this order's receipt with.
    pub fn printer_for(&self, order: OrderId, now: Timestamp) -> Result<PrinterSettings, StoreError> {
        self.check_may_print(order, now)?;
        self.printer_settings()?.ok_or_else(no_printer)
    }

    /// Everything the receipt of a completed sale shows.
    pub fn receipt_facts(&self, order: OrderId, now: Timestamp) -> Result<ReceiptFacts, StoreError> {
        self.check_may_print(order, now)?;
        let order = self.get_order(order)?;
        let first = |table: &str, id: Option<String>| -> Result<Option<Value>, StoreError> {
            Ok(match id {
                Some(id) => read_rows(&self.conn, table, "WHERE t.id = ?1", [id])?,
                None => read_rows(&self.conn, table, "LIMIT 1", [])?,
            }
            .pop()
            .map(Value::Object))
        };
        let missing = |what: &str| StoreError::corrupt(format!("no {what} for a receipt"));
        let business = first("business", None)?.ok_or_else(|| missing("business"))?;
        let branch =
            first("branches", Some(order.rows.order.branch_id.to_string()))?.ok_or_else(|| missing("branch"))?;
        // Also someone archived since: they did sell it.
        let seller = first("users", Some(order.rows.order.user_id.to_string()))?;
        let mut facts = json!({
            "order": order,
            "businessName": business["name"],
            "hasLogo": self.receipt_logo()?.is_some(),
            "currency": { "code": business["currencyCode"], "minorUnitDigits": business["currencyMinorUnitDigits"] },
            "locale": business["locale"],
            "timezone": branch.get("timezone").unwrap_or(&business["timezone"]),
            "branch": { "name": branch["name"] },
        });
        if let Some(seller) = seller {
            facts["sellerName"] = seller["name"].clone();
        }
        for property in ["address", "phoneNumber", "receiptFooter"] {
            if let Some(value) = branch.get(property) {
                facts["branch"][property] = value.clone();
            }
        }
        Ok(serde_json::from_value(facts)?)
    }

    /// The logo the business has now, as the bytes that were downloaded.
    pub fn receipt_logo(&self) -> Result<Option<Vec<u8>>, StoreError> {
        Ok(self
            .conn
            .prepare_cached("SELECT bytes FROM logo_cache WHERE logo_key = (SELECT logo_key FROM business)")?
            .query_row([], |row| row.get(0))
            .optional()?)
    }

    /// Whether the next print of this order is a copy.
    pub fn is_copy(&self, order: OrderId) -> Result<bool, StoreError> {
        self.working_till()?;
        has_mark(&self.conn, order, Once::PrintReceipt)
    }

    /// Notes a good print. From now on every print of this order is a copy.
    pub fn mark_printed(&self, order: OrderId) -> Result<(), StoreError> {
        // Between the job and this, the till may have been switched off, and keeps nothing any more.
        if self.working_till().is_ok() {
            mark(&self.conn, order, Once::PrintReceipt)?;
        }
        Ok(())
    }

    /// The settings to open the drawer with after this sale, which marks it as opened. `None` when there is nothing to
    /// open: no printer, no drawer, no cash, opened before, or not a sale of just now.
    pub fn begin_sale_drawer(&self, order: OrderId, now: Timestamp) -> Result<Option<PrinterSettings>, StoreError> {
        let till = self.working_till()?;
        let settings = self.printer_settings()?.filter(|set| set.drawer != DrawerPin::None);
        let wanted = settings.is_some()
            && is_fresh(&self.conn, &till, order, Once::OpenDrawer, now)?
            && exists(
                &self.conn,
                "SELECT 1 FROM payments WHERE order_id = ?1 AND method = 'cash' AND status = 'succeeded' AND amount > 0",
                [order.to_string()],
            )?;
        if !wanted {
            return Ok(None);
        }
        mark(&self.conn, order, Once::OpenDrawer)?;
        Ok(settings)
    }

    /// The drawer did not open for this sale after all, so it may be tried again.
    pub fn undo_sale_drawer(&self, order: OrderId) -> Result<(), StoreError> {
        self.conn
            .prepare_cached("UPDATE order_prints SET drawer_opened_at = NULL WHERE order_id = ?1")?
            .execute([order.to_string()])?;
        Ok(())
    }

    /// Records that the person logged in opens the drawer without a sale, and returns the settings to do it with.
    pub fn begin_drawer(&mut self, now: Timestamp) -> Result<PrinterSettings, StoreError> {
        let till = self.working_till()?;
        let user = self.check_may(DRAWER_OPEN)?;
        let settings = self
            .printer_settings()?
            .filter(|set| set.drawer != DrawerPin::None)
            .ok_or_else(|| StoreError::rule("no_drawer", "No cash drawer is set up at this till"))?;
        let payload = serde_json::to_string(&DrawerOpenedPayload {
            occurred_at: now,
            user_id: user,
        })?;
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        outbox::record(
            &tx,
            &till.till_id.to_string(),
            outbox::DRAWER_OPENING,
            &DrawerOpeningId::new().to_string(),
            "drawer.opened",
            &payload,
        )?;
        tx.commit()?;
        Ok(settings)
    }

    /// Who this till is, unless it was switched off.
    fn working_till(&self) -> Result<Identity, StoreError> {
        let till = self.paired()?;
        if till.revoked {
            return Err(StoreError::rule("till_locked", "This till was switched off"));
        }
        Ok(till)
    }

    /// The person logged in, if their role has this permission now.
    fn check_may(&self, permission: &str) -> Result<UserId, StoreError> {
        let user = self.seller()?;
        let allowed = self
            .current_staff()?
            .is_some_and(|staff| staff.permissions.iter().any(|one| one == permission));
        if allowed {
            Ok(user)
        } else {
            Err(StoreError::rule("permission_missing", "You are not allowed to do this"))
        }
    }

    /// A receipt is for someone logged in, or for a sale of just now: the till may have locked while it was saved.
    fn check_may_print(&self, order: OrderId, now: Timestamp) -> Result<(), StoreError> {
        let till = self.working_till()?;
        if !is_fresh(&self.conn, &till, order, Once::PrintReceipt, now)? {
            self.seller()?;
        }
        let completed = "SELECT 1 FROM orders WHERE id = ?1 AND completed_at IS NOT NULL AND kind = 'sale'";
        if exists(&self.conn, completed, [order.to_string()])? {
            Ok(())
        } else {
            Err(StoreError::rule("order_missing", "This till does not have that sale"))
        }
    }
}

/// A sale this till completed at most five minutes ago, that did not do this yet.
fn is_fresh(
    conn: &Connection,
    till: &Identity,
    order: OrderId,
    once: Once,
    now: Timestamp,
) -> Result<bool, StoreError> {
    let sold: Option<String> = conn
        .prepare_cached("SELECT occurred_at FROM orders WHERE id = ?1 AND till_id = ?2 AND completed_at IS NOT NULL")?
        .query_row([order.to_string(), till.till_id.to_string()], |row| row.get(0))
        .optional()?;
    let Some(sold) = sold else { return Ok(false) };
    let sold = Timestamp::parse(&sold).map_err(|_| StoreError::corrupt("orders.occurred_at".to_owned()))?;
    Ok(sold.plus_seconds(FRESH_SECONDS) >= now && !has_mark(conn, order, once)?)
}

fn has_mark(conn: &Connection, order: OrderId, once: Once) -> Result<bool, StoreError> {
    let sql = format!(
        "SELECT 1 FROM order_prints WHERE order_id = ?1 AND {} IS NOT NULL",
        once.mark()
    );
    exists(conn, &sql, [order.to_string()])
}

fn mark(conn: &Connection, order: OrderId, once: Once) -> Result<(), StoreError> {
    let column = once.mark();
    conn.prepare_cached(&format!(
        "INSERT INTO order_prints (order_id, {column}) VALUES (?1, ?2)
         ON CONFLICT (order_id) DO UPDATE SET {column} = coalesce({column}, excluded.{column})"
    ))?
    .execute([order.to_string(), super::now()])?;
    Ok(())
}
