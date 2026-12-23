//! Module storage seam (spec 0004). One file per module, always compiled in. Feature 9 adds
//! `create_tables` to [`TillModule`] when it builds the SQLite store; it runs only for modules
//! enabled for this till's branch. Module commands are always registered (Tauri needs a static
//! handler list) and answer a `module_disabled` error while their module is off.

mod laundry;
mod restaurant;
mod retail;

/// What every module's till storage provides.
pub trait TillModule {
    /// The module key, equal to `stackpos.key` in the module's package.json.
    const KEY: &'static str;
}

/// Every module this till build knows, by key.
pub fn module_keys() -> Vec<&'static str> {
    vec![retail::Retail::KEY, laundry::Laundry::KEY, restaurant::Restaurant::KEY]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keys_are_unique() {
        let mut keys = module_keys();
        let count = keys.len();
        keys.sort_unstable();
        keys.dedup();
        assert_eq!(keys.len(), count);
    }
}
