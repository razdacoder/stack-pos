//! The till store (spec 0008): one encrypted SQLite file with a copy of what the server sent, this till's identity and
//! the outbox. Everything that changes an order and its event happens in one transaction here.

mod catalog;
mod identity;
mod migrations;
mod note;
mod orders;
mod outbox;
mod pin_attempts;
mod printing;
mod pull;
pub mod secrets;
mod tables;
#[cfg(test)]
pub mod testing;
#[cfg(test)]
mod tests;

use std::collections::HashMap;
use std::path::Path;

use pos_types::{ErrorBody, ErrorCode};
use rusqlite::{Connection, ErrorCode as SqlCode, OptionalExtension};
use serde::Serialize;
use serde_json::Value;

pub use catalog::SyncState;
pub use identity::{Identity, PreviousIdentity};
pub use note::{TillNote, read_note, remove_note, write_note};
pub use outbox::{Batch, UnsentSummary};
pub use pin_attempts::{LoggedIn, PinTry};
pub use pull::{Applied, PullStart, PulledChanges};
pub use tables::{JsonRow, mirror_table};

/// The store file in the app data folder.
pub const STORE_FILE: &str = "till.db";

/// Why the store said no.
#[derive(Debug)]
pub enum StoreError {
    Sql(rusqlite::Error),
    /// Something in the store is not what this build writes.
    Corrupt(String),
    /// A rule of the till refused it. The code is part of the command contract.
    Rule {
        code: &'static str,
        message: String,
        /// What the screens need to say more, as the code's contract describes it.
        details: Option<Value>,
    },
}

impl StoreError {
    fn corrupt(what: String) -> StoreError {
        StoreError::Corrupt(what)
    }

    pub fn rule(code: &'static str, message: impl Into<String>) -> StoreError {
        StoreError::Rule {
            code,
            message: message.into(),
            details: None,
        }
    }

    /// The same error with its details. Only a rule has any.
    pub fn with_details(self, about: impl Serialize) -> StoreError {
        match self {
            StoreError::Rule { code, message, .. } => StoreError::Rule {
                code,
                message,
                details: serde_json::to_value(about).ok(),
            },
            other => other,
        }
    }

    /// The error a command rejects with.
    pub fn to_body(&self) -> ErrorBody {
        match self {
            StoreError::Rule { code, message, details } => ErrorBody {
                details: details.clone(),
                ..error_body(code, message.clone())
            },
            _ => error_body("store_failed", "The till could not read or write its own data"),
        }
    }
}

/// An error a command rejects with. A code that is not one is a bug, and shows as `internal_error`.
pub fn error_body(code: &str, message: impl Into<String>) -> ErrorBody {
    let code = ErrorCode::try_from(code.to_owned())
        .or_else(|_| ErrorCode::try_from("internal_error".to_owned()))
        .expect("internal_error is an error code");
    ErrorBody {
        code,
        message: message.into(),
        details: None,
    }
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StoreError::Sql(error) => write!(f, "sqlite: {error}"),
            StoreError::Corrupt(what) => write!(f, "unexpected data in the store: {what}"),
            StoreError::Rule { code, message, .. } => write!(f, "{code}: {message}"),
        }
    }
}

impl std::error::Error for StoreError {}

impl From<rusqlite::Error> for StoreError {
    fn from(error: rusqlite::Error) -> Self {
        StoreError::Sql(error)
    }
}

impl From<rusqlite_migration::Error> for StoreError {
    fn from(error: rusqlite_migration::Error) -> Self {
        match error {
            rusqlite_migration::Error::RusqliteError { err, .. } => StoreError::Sql(err),
            other => StoreError::Corrupt(other.to_string()),
        }
    }
}

impl From<serde_json::Error> for StoreError {
    fn from(error: serde_json::Error) -> Self {
        // Its text may quote a value, so only where it was is kept.
        StoreError::Corrupt(format!("json, line {} column {}", error.line(), error.column()))
    }
}

/// Why the store file could not be opened.
#[derive(Debug)]
pub enum OpenError {
    /// The key does not fit, or the file is damaged.
    Unreadable,
    /// Anything else, such as a full disk: trying again may work.
    Failed(StoreError),
}

/// The open store. It lives on one thread, so nothing here locks.
pub struct Store {
    conn: Connection,
    /// When each order last got an event or a confirmation, counted in steps. A pull that started before must not
    /// overwrite it. Only as old as this run of the app, like the pull itself.
    activity: HashMap<String, u64>,
    step: u64,
    /// Whose PIN was entered. Only in memory, so the till always starts locked (spec 0009).
    logged_in: Option<LoggedIn>,
}

impl Store {
    /// Opens the encrypted file at `path`, or makes it. `key` is 32 bytes in hex.
    pub fn open(path: &Path, key: &str) -> Result<Store, OpenError> {
        let failed = |error: rusqlite::Error| match error.sqlite_error_code() {
            Some(SqlCode::NotADatabase | SqlCode::DatabaseCorrupt) => OpenError::Unreadable,
            _ => OpenError::Failed(error.into()),
        };
        let conn = Connection::open(path).map_err(failed)?;
        conn.pragma_update(None, "key", format!("x'{key}'")).map_err(failed)?;
        // The first read is what finds out whether the key fits.
        conn.query_row("SELECT count(*) FROM sqlite_schema", [], |_| Ok(()))
            .map_err(failed)?;
        conn.pragma_update(None, "journal_mode", "WAL").map_err(failed)?;
        conn.pragma_update(None, "synchronous", "FULL").map_err(failed)?;
        conn.pragma_update(None, "secure_delete", "ON").map_err(failed)?;
        // Rows arrive in any order.
        conn.pragma_update(None, "foreign_keys", "OFF").map_err(failed)?;
        // Temporary tables hold order IDs only, but nothing of the till goes to disk unencrypted.
        conn.pragma_update(None, "temp_store", "MEMORY").map_err(failed)?;
        conn.set_prepared_statement_cache_capacity(128);
        Store::from_connection(conn).map_err(|error| match error {
            StoreError::Sql(error) => failed(error),
            other => OpenError::Failed(other),
        })
    }

    fn from_connection(mut conn: Connection) -> Result<Store, StoreError> {
        migrations::migrate(&mut conn)?;
        let store = Store {
            conn,
            activity: HashMap::new(),
            step: 0,
            logged_in: None,
        };
        store.start_over_after_update()?;
        Ok(store)
    }

    /// Notes that something happened to an order now.
    fn touch(&mut self, order_id: &str) {
        self.step += 1;
        self.activity.insert(order_id.to_owned(), self.step);
    }
}

/// `true` when the query finds a row.
fn exists(conn: &Connection, sql: &str, params: impl rusqlite::Params) -> Result<bool, StoreError> {
    Ok(conn
        .prepare_cached(sql)?
        .query_row(params, |_| Ok(()))
        .optional()?
        .is_some())
}

/// This moment, as the store and the wire write it.
fn now() -> String {
    pos_types::Timestamp::now().to_string()
}
