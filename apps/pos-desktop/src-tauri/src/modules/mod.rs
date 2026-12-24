//! Module storage seam (spec 0004). One file per module, always compiled in. `create_tables` runs after a download,
//! only for modules enabled for this till's branch. Module commands are always registered (Tauri needs a static
//! handler list) and answer a `module_disabled` error while their module is off.

mod laundry;
mod restaurant;
mod retail;

use rusqlite::Connection;

/// What every module's till storage provides.
pub trait TillModule {
    /// The module key, equal to `stackpos.key` in the module's package.json.
    const KEY: &'static str;

    /// Makes the module's own tables, if they are not there yet. Runs inside the transaction that saves a download.
    fn create_tables(_conn: &Connection) -> rusqlite::Result<()> {
        Ok(())
    }
}

/// A module as the store sees it.
pub struct ModuleStorage {
    pub key: &'static str,
    pub create_tables: fn(&Connection) -> rusqlite::Result<()>,
}

const fn storage<M: TillModule>() -> ModuleStorage {
    ModuleStorage {
        key: M::KEY,
        create_tables: M::create_tables,
    }
}

/// Every module this till build knows.
pub const fn all() -> [ModuleStorage; 3] {
    [
        storage::<retail::Retail>(),
        storage::<laundry::Laundry>(),
        storage::<restaurant::Restaurant>(),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_unique() {
        let mut keys: Vec<_> = all().iter().map(|module| module.key).collect();
        let count = keys.len();
        keys.sort_unstable();
        keys.dedup();
        assert_eq!(keys.len(), count);
    }
}
