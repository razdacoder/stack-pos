//! What the screens read from the mirror, and the sync state row.

use base64::Engine;
use pos_types::SafeCount;
use pos_types::tauri::{
    BrandingState, ListStaffResult, ModuleState, SellableItem, SellableItemsResult, TillBranding, TillStaff,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use sync_protocol::Logo;

use super::tables::{read_rows, typed};
use super::{Store, StoreError};

/// The parts of `sync_state` the status shows.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SyncState {
    pub last_push_at: Option<String>,
    pub last_pull_at: Option<String>,
    pub drift_ms: Option<i64>,
    pub block: Option<String>,
    pub last_error: Option<String>,
    pub epoch: Option<String>,
}

impl Store {
    pub fn sync_state(&self) -> Result<SyncState, StoreError> {
        Ok(self
            .conn
            .prepare_cached("SELECT last_push_at, last_pull_at, drift_ms, block, last_error, epoch FROM sync_state")?
            .query_row([], |row| {
                Ok(SyncState {
                    last_push_at: row.get(0)?,
                    last_pull_at: row.get(1)?,
                    drift_ms: row.get(2)?,
                    block: row.get(3)?,
                    last_error: row.get(4)?,
                    epoch: row.get(5)?,
                })
            })?)
    }

    pub fn set_drift(&self, ms: i64) -> Result<(), StoreError> {
        self.conn
            .prepare_cached("UPDATE sync_state SET drift_ms = ?1")?
            .execute([ms])?;
        Ok(())
    }

    /// What holds sync back, and the last thing that went wrong. Both go once a request works.
    pub fn set_trouble(&self, block: Option<&str>, last_error: Option<&str>) -> Result<(), StoreError> {
        self.conn
            .prepare_cached("UPDATE sync_state SET block = ?1, last_error = ?2")?
            .execute(params![block, last_error])?;
        Ok(())
    }

    /// A locked till can't pull, so it takes a changed epoch from the server's answer.
    pub fn set_epoch(&self, epoch: &str) -> Result<(), StoreError> {
        self.conn.execute("UPDATE sync_state SET epoch = ?1", [epoch])?;
        Ok(())
    }

    /// The module rows the webview works out which modules run from.
    pub fn module_state(&self) -> Result<ModuleState, StoreError> {
        let branch = self.identity()?.map(|till| till.branch_id);
        let rows = read_rows(&self.conn, "module_settings", "ORDER BY t.module, t.id", [])?;
        let primary: Option<String> = self
            .conn
            .prepare_cached("SELECT primary_module FROM business")?
            .query_row([], |row| row.get(0))
            .optional()?;
        Ok(ModuleState {
            primary_module: primary,
            branch_id: branch,
            rows: typed(rows)?,
        })
    }

    /// The business name, language, money and logo, once the first download is saved.
    pub fn branding_state(&self) -> Result<BrandingState, StoreError> {
        let Some(business) = read_rows(&self.conn, "business", "LIMIT 1", [])?.pop() else {
            return Ok(BrandingState { branding: None });
        };
        let logo = self
            .conn
            .prepare_cached("SELECT mime, width, height, bytes FROM logo_cache WHERE logo_key = ?1")?
            .query_row([business.get("logoKey").and_then(Value::as_str)], |row| {
                Ok(json!({
                    "mime": row.get::<_, String>(0)?,
                    "width": row.get::<_, i64>(1)?,
                    "height": row.get::<_, i64>(2)?,
                    "dataBase64": base64::engine::general_purpose::STANDARD.encode(row.get_ref(3)?.as_blob()?),
                }))
            })
            .optional()?;
        let mut branding = json!({
            "name": business.get("name"),
            "locale": business.get("locale"),
            "currency": {
                "code": business.get("currencyCode"),
                "minorUnitDigits": business.get("currencyMinorUnitDigits"),
            },
        });
        for (property, value) in [("accent", business.get("brandAccent").cloned()), ("logo", logo)] {
            if let Some(value) = value {
                branding[property] = value;
            }
        }
        let branding: TillBranding = serde_json::from_value(branding)?;
        Ok(BrandingState {
            branding: Some(branding),
        })
    }

    /// The logo the business has now, when the cache holds another one or none. A removed logo leaves the cache.
    pub fn logo_wanted(&self) -> Result<Option<String>, StoreError> {
        let current: Option<String> = self
            .conn
            .prepare_cached("SELECT logo_key FROM business")?
            .query_row([], |row| row.get(0))
            .optional()?
            .flatten();
        let cached: Option<String> = self
            .conn
            .prepare_cached("SELECT logo_key FROM logo_cache")?
            .query_row([], |row| row.get(0))
            .optional()?;
        if current.is_none() && cached.is_some() {
            self.conn.execute("DELETE FROM logo_cache", [])?;
        }
        Ok(current.filter(|key| cached.as_ref() != Some(key)))
    }

    /// Keeps the logo's bytes under the key they belong to.
    pub fn cache_logo(&self, key: &str, logo: &Logo) -> Result<(), StoreError> {
        self.conn.execute(
            "INSERT OR REPLACE INTO logo_cache (one, logo_key, mime, width, height, bytes)
             VALUES (1, ?1, ?2, ?3, ?4, ?5)",
            params![key, logo.mime, logo.width, logo.height, logo.bytes],
        )?;
        Ok(())
    }

    /// Everything this branch can sell, with the price it has here.
    pub fn sellable_items(&self) -> Result<SellableItemsResult, StoreError> {
        let till = self.paired()?;
        let mut taxes = self.conn.prepare_cached(
            "SELECT r.id, r.name, r.rate_bp, r.inclusive FROM product_tax_rates p JOIN tax_rates r ON r.id = p.tax_rate_id
             WHERE p.product_id = ?1 AND p.removed_at IS NULL AND r.archived_at IS NULL ORDER BY r.name, r.id",
        )?;
        let mut statement = self.conn.prepare_cached(
            "SELECT v.id, p.id, p.category_id, p.name, v.name, v.sku, v.unit, coalesce(b.price_override, v.price)
             FROM variants v JOIN products p ON p.id = v.product_id
             LEFT JOIN branch_variants b ON b.variant_id = v.id AND b.branch_id = ?1 AND b.removed_at IS NULL
             WHERE v.archived_at IS NULL AND p.archived_at IS NULL AND coalesce(b.available, 1) = 1
             ORDER BY p.name, v.sort_order, v.id",
        )?;
        let mut rows = statement.query([till.branch_id.to_string()])?;
        let mut items = Vec::new();
        while let Some(row) = rows.next()? {
            let product_id: String = row.get(1)?;
            let item_taxes = taxes
                .query_map([&product_id], |tax| {
                    Ok(json!({
                        "taxRateId": tax.get::<_, String>(0)?,
                        "name": tax.get::<_, String>(1)?,
                        "rateBp": tax.get::<_, i64>(2)?,
                        "inclusive": tax.get::<_, bool>(3)?,
                    }))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            let mut item = json!({
                "variantId": row.get::<_, String>(0)?,
                "productId": product_id,
                "productName": row.get::<_, String>(3)?,
                "unit": row.get::<_, String>(6)?,
                "unitPrice": row.get::<_, i64>(7)?,
                "taxes": item_taxes,
            });
            for (property, column) in [("categoryId", 2), ("variantName", 4), ("sku", 5)] {
                if let Some(value) = row.get::<_, Option<String>>(column)? {
                    item[property] = Value::String(value);
                }
            }
            items.push(serde_json::from_value::<SellableItem>(item)?);
        }
        Ok(SellableItemsResult { items })
    }

    /// Everyone who can log in at this till: the branch's people and the owner, if they have a PIN. The hash itself
    /// never leaves the store.
    pub fn list_staff(&self) -> Result<ListStaffResult, StoreError> {
        let till = self.paired()?;
        let mut statement = self.conn.prepare_cached(
            "SELECT u.id, u.name, r.key, r.permissions FROM users u JOIN roles r ON r.id = u.role_id
             WHERE u.archived_at IS NULL AND r.archived_at IS NULL AND u.pin_hash IS NOT NULL
               AND (r.key = 'owner' OR EXISTS (SELECT 1 FROM user_branches b
                    WHERE b.user_id = u.id AND b.branch_id = ?1 AND b.removed_at IS NULL))
             ORDER BY u.name, u.id",
        )?;
        let rows = statement
            .query_map([till.branch_id.to_string()], |row| {
                Ok([row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?])
            })?
            .collect::<Result<Vec<[String; 4]>, _>>()?;
        let staff = rows
            .into_iter()
            .map(|[id, name, role_key, permissions]| {
                Ok(TillStaff {
                    user_id: super::identity::id(&id)?,
                    name,
                    role_key,
                    permissions: serde_json::from_str(&permissions)?,
                })
            })
            .collect::<Result<_, StoreError>>()?;
        Ok(ListStaffResult { staff })
    }

    /// How many orders are open here, for the wait before a module change.
    pub fn open_orders(&self) -> Result<SafeCount, StoreError> {
        let count: i64 = self
            .conn
            .prepare_cached("SELECT count(*) FROM orders WHERE completed_at IS NULL AND voided_at IS NULL")?
            .query_row([], |row| row.get(0))?;
        SafeCount::new(count).map_err(|_| StoreError::corrupt("order count".to_owned()))
    }
}

/// Makes the tables of every module that is on for this till's branch (spec 0004). Data of a module that is switched
/// off stays.
pub(super) fn create_module_tables(conn: &Connection) -> Result<(), StoreError> {
    let mut statement = conn.prepare_cached(
        "SELECT ?1 WHERE (EXISTS (SELECT 1 FROM business WHERE primary_module = ?1)
             OR EXISTS (SELECT 1 FROM module_settings WHERE module = ?1 AND branch_id IS NULL AND enabled = 1))
           AND NOT EXISTS (SELECT 1 FROM module_settings s JOIN till_identity i ON i.branch_id = s.branch_id
             WHERE s.module = ?1 AND s.enabled = 0)",
    )?;
    for module in crate::modules::all() {
        if statement.exists([module.key])? {
            (module.create_tables)(conn)?;
        }
    }
    Ok(())
}
