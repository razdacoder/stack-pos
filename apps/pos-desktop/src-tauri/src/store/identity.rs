//! Who this till is, who it was before, and what is left when it is switched off.

use std::str::FromStr;

use pos_types::ids::{BranchId, TillId};
use pos_types::sync::{PairTillResponse, PreviousTill};
use rusqlite::{OptionalExtension, Row, TransactionBehavior, params};

use super::tables::ORDER_TABLES;
use super::{Store, StoreError, now, tables};

/// Who this till is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Identity {
    pub till_id: TillId,
    pub code: String,
    pub name: String,
    pub branch_id: BranchId,
    pub server_url: String,
    pub paired_at: String,
    /// The server switched this till off: it may only send what is left.
    pub revoked: bool,
}

/// A till this machine was before, with the token that proved it.
pub type PreviousIdentity = PreviousTill;

pub(super) fn id<T: FromStr>(text: &str) -> Result<T, StoreError> {
    text.parse()
        .map_err(|_| StoreError::corrupt(format!("not an ID: {text}")))
}

impl Store {
    /// Who this till is, or `None` before it was paired.
    pub fn identity(&self) -> Result<Option<Identity>, StoreError> {
        let read = |row: &Row<'_>| -> rusqlite::Result<[String; 7]> {
            Ok([
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
                row.get(5)?,
                row.get(6)?,
            ])
        };
        let found = self
            .conn
            .prepare_cached(
                "SELECT till_id, code, name, branch_id, server_url, paired_at, state FROM till_identity WHERE one = 1",
            )?
            .query_row([], read)
            .optional()?;
        let Some([till_id, code, name, branch_id, server_url, paired_at, state]) = found else {
            return Ok(None);
        };
        Ok(Some(Identity {
            till_id: id(&till_id)?,
            code,
            name,
            branch_id: id(&branch_id)?,
            server_url,
            paired_at,
            revoked: state == "revoked",
        }))
    }

    /// The identity, or the `not_paired` error.
    pub(super) fn paired(&self) -> Result<Identity, StoreError> {
        self.identity()?
            .ok_or_else(|| StoreError::rule("not_paired", "This till is not paired"))
    }

    /// Keeps the current identity and its token before a new one is asked for, so its unsent sales can still be told
    /// apart. Asking twice changes nothing.
    pub fn keep_identity(&self, token: &str) -> Result<(), StoreError> {
        let Some(old) = self.identity()? else { return Ok(()) };
        self.conn.execute(
            "INSERT INTO previous_tills (till_id, code, name, branch_id, token) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT DO NOTHING",
            params![
                old.till_id.to_string(),
                old.code,
                old.name,
                old.branch_id.to_string(),
                token
            ],
        )?;
        Ok(())
    }

    /// The token of an older identity, or of the current one while a new pairing is under way.
    pub fn kept_token(&self, till: TillId) -> Result<Option<String>, StoreError> {
        Ok(self
            .conn
            .prepare_cached("SELECT token FROM previous_tills WHERE till_id = ?1")?
            .query_row([till.to_string()], |row| row.get(0))
            .optional()?)
    }

    /// Every older identity that still has an event in the outbox, sent or not (spec 0008, *Pairing*).
    pub fn previous_tills(&self) -> Result<Vec<PreviousIdentity>, StoreError> {
        let mut statement = self.conn.prepare_cached(
            "SELECT till_id, code, name, branch_id, token FROM previous_tills
             WHERE till_id IN (SELECT till_id FROM outbox) ORDER BY till_id",
        )?;
        let rows = statement
            .query_map([], |row| {
                Ok([row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?])
            })?
            .collect::<Result<Vec<[String; 5]>, _>>()?;
        rows.into_iter()
            .map(|[till_id, code, name, branch_id, token]| {
                Ok(PreviousTill {
                    till_id: id(&till_id)?,
                    code,
                    name,
                    branch_id: id(&branch_id)?,
                    token,
                })
            })
            .collect()
    }

    /// Becomes the till the server just paired. The store, its event numbers and its epoch stay; order numbers start
    /// again at 1, and everything is downloaded again.
    pub fn become_till(&mut self, paired: &PairTillResponse, server_url: &str) -> Result<(), StoreError> {
        let old = self.identity()?;
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let (till_id, branch_id) = (paired.till_id.to_string(), paired.branch_id.to_string());
        tx.execute(
            "INSERT OR REPLACE INTO till_identity (one, till_id, code, name, branch_id, server_url, paired_at, state)
             VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, 'active')",
            params![
                till_id,
                paired.till_code,
                paired.till_name,
                branch_id,
                server_url,
                now()
            ],
        )?;
        if let Some(old) = old
            && old.till_id != paired.till_id
        {
            tx.execute("UPDATE counters SET next_order_seq = 1", [])?;
            // The server does the same: this machine still holds the open orders it held, if it stayed in the branch.
            tx.execute(
                "UPDATE orders SET held_by_till_id = ?1
                 WHERE held_by_till_id = ?2 AND branch_id = ?3 AND completed_at IS NULL AND voided_at IS NULL",
                params![till_id, old.till_id.to_string(), branch_id],
            )?;
        }
        tx.execute(
            "UPDATE sync_state SET cursor = NULL, last_pull_at = NULL, block = NULL, last_error = NULL",
            [],
        )?;
        tx.commit()?;
        self.log_out();
        Ok(())
    }

    /// Points the till at another address of the same server.
    pub fn set_server_url(&self, url: &str) -> Result<(), StoreError> {
        self.conn.execute("UPDATE till_identity SET server_url = ?1", [url])?;
        Ok(())
    }

    /// Switches the till off (spec 0008, *Locking a revoked till*): everything goes but the unsent events, their
    /// orders and who the till is. The file is rewritten so nothing deleted stays in it.
    pub fn lock(&mut self) -> Result<(), StoreError> {
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        tx.execute("DELETE FROM outbox WHERE state = 'confirmed'", [])?;
        tx.execute("DELETE FROM refresh_orders", [])?;
        tx.execute("DELETE FROM logo_cache", [])?;
        tx.execute("DELETE FROM printer_settings", [])?;
        tx.execute("DELETE FROM order_prints", [])?;
        for table in tables::MIRROR.iter().filter(|t| !ORDER_TABLES.contains(&t.name)) {
            tx.execute(&format!("DELETE FROM {}", table.name), [])?;
        }
        delete_orders_not_in(&tx, "SELECT entity_id FROM outbox")?;
        tx.execute("UPDATE till_identity SET state = 'revoked'", [])?;
        tx.execute("UPDATE sync_state SET cursor = NULL, block = NULL", [])?;
        tx.commit()?;
        self.log_out();
        self.shrink()
    }

    /// Finishes a lock that a crash cut short between its commit and the rewrite.
    pub fn shrink(&self) -> Result<(), StoreError> {
        self.conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?;
        self.conn.execute_batch("VACUUM")?;
        self.conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?;
        Ok(())
    }
}

/// Deletes every order, with its rows, whose ID the query does not return.
pub(super) fn delete_orders_not_in(conn: &rusqlite::Connection, kept: &str) -> Result<(), StoreError> {
    for table in ORDER_TABLES {
        let doomed = match table {
            "orders" => format!("id NOT IN ({kept})"),
            "order_item_modifiers" | "order_item_taxes" => {
                format!("order_item_id NOT IN (SELECT id FROM order_items WHERE order_id IN ({kept}))")
            }
            _ => format!("order_id NOT IN ({kept})"),
        };
        conn.execute(&format!("DELETE FROM {table} WHERE {doomed}"), [])?;
    }
    Ok(())
}
