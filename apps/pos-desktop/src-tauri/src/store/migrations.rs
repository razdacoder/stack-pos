//! The till store's own migrations: forward only, numbered by `user_version`.

use rusqlite::Connection;
use rusqlite_migration::{M, Migrations};

use super::StoreError;

const STEPS: &[M<'static>] = &[
    M::up(include_str!("migrations/0001_till_store.sql")),
    M::up(include_str!("migrations/0002_pin_attempts.sql")),
    M::up(include_str!("migrations/0003_printing.sql")),
];

/// Brings the store up to this build's shape.
pub fn migrate(conn: &mut Connection) -> Result<(), StoreError> {
    Ok(Migrations::from_slice(STEPS).to_latest(conn)?)
}

#[cfg(test)]
pub fn in_memory() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    migrate(&mut conn).unwrap();
    conn
}
