//! The mirrored tables: which columns each has, and how a contract shaped row goes in and comes out.
//! Names are the server's; a row's properties are their camelCase, and a null column is a missing property.

use std::collections::HashMap;
use std::sync::LazyLock;

use pos_types::sync::*;
use rusqlite::types::{ToSql, ToSqlOutput, Value as SqlValue, ValueRef};
use rusqlite::{Connection, Params, Row, params_from_iter};
use serde::de::DeserializeOwned;
use serde_json::{Map, Value};

use self::Kind::{Bool, Int, Json, Text};
use super::StoreError;

/// A row as its contract shapes it.
pub type JsonRow = Map<String, Value>;

/// How a column's value is stored.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Text,
    Int,
    Bool,
    Json,
}

/// One table the till keeps a copy of.
pub struct MirrorTable {
    pub name: &'static str,
    pub keys: &'static [&'static str],
    /// Does the row match its contract?
    check: fn(&Value) -> Result<(), serde_json::Error>,
    pub columns: &'static [(&'static str, Kind)],
}

fn check<T: DeserializeOwned>(row: &Value) -> Result<(), serde_json::Error> {
    T::deserialize(row).map(drop)
}

/// Every mirrored table (`pulledTables` in packages/core).
pub static MIRROR: &[MirrorTable] = &[
    MirrorTable {
        name: "business",
        keys: &["id"],
        check: check::<PulledBusiness>,
        columns: &[
            ("brand_accent", Text),
            ("currency_code", Text),
            ("currency_locked_at", Text),
            ("currency_minor_unit_digits", Int),
            ("id", Text),
            ("locale", Text),
            ("logo_height", Int),
            ("logo_key", Text),
            ("logo_mime", Text),
            ("logo_size_bytes", Int),
            ("logo_width", Int),
            ("name", Text),
            ("primary_module", Text),
            ("pull_epoch", Text),
            ("singleton", Bool),
            ("timezone", Text),
        ],
    },
    MirrorTable {
        name: "branches",
        keys: &["id"],
        check: check::<PulledBranch>,
        columns: &[
            ("address", Text),
            ("archived_at", Text),
            ("code", Text),
            ("id", Text),
            ("name", Text),
            ("phone_number", Text),
            ("receipt_footer", Text),
            ("timezone", Text),
        ],
    },
    MirrorTable {
        name: "module_settings",
        keys: &["id"],
        check: check::<PulledModuleSetting>,
        columns: &[
            ("branch_id", Text),
            ("enabled", Bool),
            ("id", Text),
            ("module", Text),
            ("settings", Json),
        ],
    },
    MirrorTable {
        name: "roles",
        keys: &["id"],
        check: check::<PulledRole>,
        columns: &[
            ("archived_at", Text),
            ("id", Text),
            ("is_system", Bool),
            ("key", Text),
            ("name", Text),
            ("permissions", Json),
        ],
    },
    MirrorTable {
        name: "users",
        keys: &["id"],
        check: check::<PulledUser>,
        columns: &[
            ("archived_at", Text),
            ("id", Text),
            ("name", Text),
            ("pin_hash", Text),
            ("role_id", Text),
        ],
    },
    MirrorTable {
        name: "user_branches",
        keys: &["user_id", "branch_id"],
        check: check::<PulledUserBranch>,
        columns: &[("branch_id", Text), ("removed_at", Text), ("user_id", Text)],
    },
    MirrorTable {
        name: "categories",
        keys: &["id"],
        check: check::<PulledCategory>,
        columns: &[
            ("archived_at", Text),
            ("id", Text),
            ("name", Text),
            ("parent_id", Text),
            ("sort_order", Int),
        ],
    },
    MirrorTable {
        name: "products",
        keys: &["id"],
        check: check::<PulledProduct>,
        columns: &[
            ("archived_at", Text),
            ("category_id", Text),
            ("description", Text),
            ("id", Text),
            ("module", Text),
            ("name", Text),
            ("track_stock", Bool),
        ],
    },
    MirrorTable {
        name: "variants",
        keys: &["id"],
        check: check::<PulledVariant>,
        columns: &[
            ("archived_at", Text),
            ("barcode", Text),
            ("cost_price", Int),
            ("id", Text),
            ("is_default", Bool),
            ("name", Text),
            ("price", Int),
            ("product_id", Text),
            ("sku", Text),
            ("sort_order", Int),
            ("unit", Text),
        ],
    },
    MirrorTable {
        name: "branch_variants",
        keys: &["branch_id", "variant_id"],
        check: check::<PulledBranchVariant>,
        columns: &[
            ("available", Bool),
            ("branch_id", Text),
            ("price_override", Int),
            ("removed_at", Text),
            ("variant_id", Text),
        ],
    },
    MirrorTable {
        name: "tax_rates",
        keys: &["id"],
        check: check::<PulledTaxRate>,
        columns: &[
            ("archived_at", Text),
            ("id", Text),
            ("inclusive", Bool),
            ("name", Text),
            ("rate_bp", Int),
        ],
    },
    MirrorTable {
        name: "product_tax_rates",
        keys: &["product_id", "tax_rate_id"],
        check: check::<PulledProductTaxRate>,
        columns: &[("product_id", Text), ("removed_at", Text), ("tax_rate_id", Text)],
    },
    MirrorTable {
        name: "modifier_groups",
        keys: &["id"],
        check: check::<PulledModifierGroup>,
        columns: &[
            ("archived_at", Text),
            ("id", Text),
            ("max_select", Int),
            ("min_select", Int),
            ("name", Text),
        ],
    },
    MirrorTable {
        name: "modifiers",
        keys: &["id"],
        check: check::<PulledModifier>,
        columns: &[
            ("archived_at", Text),
            ("group_id", Text),
            ("id", Text),
            ("name", Text),
            ("price", Int),
            ("sort_order", Int),
        ],
    },
    MirrorTable {
        name: "product_modifier_groups",
        keys: &["product_id", "group_id"],
        check: check::<PulledProductModifierGroup>,
        columns: &[
            ("group_id", Text),
            ("product_id", Text),
            ("removed_at", Text),
            ("sort_order", Int),
        ],
    },
    MirrorTable {
        name: "discounts",
        keys: &["id"],
        check: check::<PulledDiscount>,
        columns: &[
            ("archived_at", Text),
            ("id", Text),
            ("kind", Text),
            ("name", Text),
            ("requires_approval", Bool),
            ("scope", Text),
            ("value", Int),
        ],
    },
    MirrorTable {
        name: "payment_providers",
        keys: &["id"],
        check: check::<PulledPaymentProvider>,
        columns: &[
            ("archived_at", Text),
            ("config", Json),
            ("enabled", Bool),
            ("id", Text),
            ("key", Text),
            ("kind", Text),
            ("name", Text),
        ],
    },
    MirrorTable {
        name: "customers",
        keys: &["id"],
        check: check::<PulledCustomer>,
        columns: &[
            ("credit_balance", Int),
            ("email", Text),
            ("erased_at", Text),
            ("id", Text),
            ("merged_into_id", Text),
            ("name", Text),
            ("note", Text),
            ("notify_opt_in", Bool),
            ("phone_e164", Text),
        ],
    },
    MirrorTable {
        name: "orders",
        keys: &["id"],
        check: check::<PulledOrder>,
        columns: &[
            ("branch_id", Text),
            ("business_date", Text),
            ("completed_at", Text),
            ("customer_id", Text),
            ("discount_total", Int),
            ("held_by_till_id", Text),
            ("id", Text),
            ("invoice_no", Int),
            ("invoice_series", Text),
            ("kind", Text),
            ("module", Text),
            ("note", Text),
            ("occurred_at", Text),
            ("order_seq", Int),
            ("original_order_id", Text),
            ("paid_total", Int),
            ("pricing_version", Int),
            ("revision", Int),
            ("shift_id", Text),
            ("status", Text),
            ("subtotal", Int),
            ("tax_total", Int),
            ("till_code", Text),
            ("till_id", Text),
            ("total", Int),
            ("user_id", Text),
            ("voided_at", Text),
            ("voided_by_user_id", Text),
        ],
    },
    MirrorTable {
        name: "order_items",
        keys: &["id"],
        check: check::<PulledOrderItem>,
        columns: &[
            ("category_id", Text),
            ("charge_key", Text),
            ("id", Text),
            ("line_discount", Int),
            ("line_no", Int),
            ("line_subtotal", Int),
            ("line_tax", Int),
            ("line_total", Int),
            ("note", Text),
            ("order_id", Text),
            ("original_item_id", Text),
            ("product_id", Text),
            ("product_name", Text),
            ("quantity_milli", Int),
            ("sku", Text),
            ("unit", Text),
            ("unit_price", Int),
            ("variant_id", Text),
            ("variant_name", Text),
            ("voided_at", Text),
            ("voided_by_user_id", Text),
        ],
    },
    MirrorTable {
        name: "order_item_modifiers",
        keys: &["id"],
        check: check::<PulledOrderItemModifier>,
        columns: &[
            ("amount", Int),
            ("group_name", Text),
            ("id", Text),
            ("modifier_id", Text),
            ("name", Text),
            ("order_item_id", Text),
            ("quantity_milli", Int),
            ("removed_at", Text),
            ("unit_price", Int),
        ],
    },
    MirrorTable {
        name: "order_item_taxes",
        keys: &["id"],
        check: check::<PulledOrderItemTax>,
        columns: &[
            ("amount", Int),
            ("id", Text),
            ("inclusive", Bool),
            ("name", Text),
            ("order_item_id", Text),
            ("rate_bp", Int),
            ("removed_at", Text),
            ("tax_rate_id", Text),
        ],
    },
    MirrorTable {
        name: "order_discounts",
        keys: &["id"],
        check: check::<PulledOrderDiscount>,
        columns: &[
            ("amount", Int),
            ("approved_by_user_id", Text),
            ("discount_id", Text),
            ("id", Text),
            ("kind", Text),
            ("name", Text),
            ("order_id", Text),
            ("order_item_id", Text),
            ("position", Int),
            ("removed_at", Text),
            ("value", Int),
        ],
    },
    MirrorTable {
        name: "payments",
        keys: &["id"],
        check: check::<PulledPayment>,
        columns: &[
            ("amount", Int),
            ("approved_by_user_id", Text),
            ("change_given", Int),
            ("id", Text),
            ("manual_ref", Text),
            ("method", Text),
            ("occurred_at", Text),
            ("order_id", Text),
            ("provider_id", Text),
            ("provider_ref", Text),
            ("refund_of_payment_id", Text),
            ("shift_id", Text),
            ("status", Text),
            ("tendered", Int),
            ("till_id", Text),
            ("user_id", Text),
        ],
    },
];

/// The tables whose rows belong to an order, children first.
pub const ORDER_TABLES: [&str; 6] = [
    "order_item_modifiers",
    "order_item_taxes",
    "order_discounts",
    "order_items",
    "payments",
    "orders",
];

/// What a table's statements look like, worked out once.
struct Prepared {
    table: &'static MirrorTable,
    /// The property name of each column, in column order.
    properties: Vec<String>,
    upsert: String,
    select: String,
}

static PREPARED: LazyLock<HashMap<&'static str, Prepared>> = LazyLock::new(|| {
    MIRROR
        .iter()
        .map(|table| {
            let columns: Vec<&str> = table.columns.iter().map(|(name, _)| *name).collect();
            let marks = vec!["?"; columns.len()].join(", ");
            let list = columns.join(", ");
            let prepared = Prepared {
                table,
                properties: columns.iter().map(|name| camel_case(name)).collect(),
                upsert: format!("INSERT OR REPLACE INTO {} ({list}) VALUES ({marks})", table.name),
                select: columns.iter().map(|c| format!("t.{c}")).collect::<Vec<_>>().join(", "),
            };
            (table.name, prepared)
        })
        .collect()
});

/// Changes whenever a mirrored table or column does, so an updated app downloads everything again.
pub static PULL_SCHEMA: LazyLock<String> = LazyLock::new(|| {
    // FNV-1a: the value is stored, so it must stay the same between builds.
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for table in MIRROR {
        for name in std::iter::once(table.name).chain(table.columns.iter().map(|(column, _)| *column)) {
            for byte in name.bytes().chain(*b"\n") {
                hash = (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
            }
        }
    }
    format!("{hash:016x}")
});

fn camel_case(column: &str) -> String {
    let mut out = String::with_capacity(column.len());
    let mut upper = false;
    for c in column.chars() {
        match c {
            '_' => upper = true,
            c if upper => {
                out.push(c.to_ascii_uppercase());
                upper = false;
            }
            c => out.push(c),
        }
    }
    out
}

/// The mirrored table of this name, if the till keeps one.
pub fn mirror_table(name: &str) -> Option<&'static MirrorTable> {
    PREPARED.get(name).map(|p| p.table)
}

impl MirrorTable {
    /// Checks a downloaded row against its contract.
    pub fn check(&self, row: &Value) -> Result<(), serde_json::Error> {
        (self.check)(row)
    }
}

/// A bound value, borrowed where it can be: a full download binds millions of them.
struct Bound<'a>(&'a Value, Kind);

impl ToSql for Bound<'_> {
    fn to_sql(&self) -> rusqlite::Result<ToSqlOutput<'_>> {
        Ok(match (self.0, self.1) {
            (value, Json) => ToSqlOutput::Owned(SqlValue::Text(value.to_string())),
            (Value::Null, _) => ToSqlOutput::Owned(SqlValue::Null),
            (Value::String(text), Text) => ToSqlOutput::Borrowed(ValueRef::Text(text.as_bytes())),
            (Value::Bool(on), Bool) => ToSqlOutput::Owned(SqlValue::Integer(i64::from(*on))),
            (Value::Number(n), Int) if n.as_i64().is_some() => {
                ToSqlOutput::Owned(SqlValue::Integer(n.as_i64().unwrap_or_default()))
            }
            (value, kind) => {
                let message = format!("{value} is not a {kind:?} value");
                return Err(rusqlite::Error::ToSqlConversionFailure(message.into()));
            }
        })
    }
}

/// Writes a whole row over whatever was there. A missing property is stored as null.
pub fn write_row(conn: &Connection, table: &str, row: &JsonRow) -> Result<(), StoreError> {
    let prepared = prepared(table)?;
    let values = prepared
        .properties
        .iter()
        .zip(prepared.table.columns)
        .map(|(property, (_, kind))| row.get(property).map(|value| Bound(value, *kind)));
    conn.prepare_cached(&prepared.upsert)?
        .execute(params_from_iter(values))?;
    Ok(())
}

/// Reads whole rows of `table` (named `t` in `rest`, the SQL after `FROM <table> t`).
pub fn read_rows(conn: &Connection, table: &str, rest: &str, params: impl Params) -> Result<Vec<JsonRow>, StoreError> {
    let prepared = prepared(table)?;
    let sql = format!("SELECT {} FROM {table} t {rest}", prepared.select);
    let mut statement = conn.prepare_cached(&sql)?;
    let mut rows = statement.query(params)?;
    let mut found = Vec::new();
    while let Some(row) = rows.next()? {
        found.push(to_json(prepared, row)?);
    }
    Ok(found)
}

fn to_json(prepared: &Prepared, row: &Row<'_>) -> Result<JsonRow, StoreError> {
    let mut json = JsonRow::new();
    for (i, (property, (column, kind))) in prepared.properties.iter().zip(prepared.table.columns).enumerate() {
        let value = match (row.get_ref(i)?, kind) {
            (ValueRef::Null, _) => continue,
            (ValueRef::Integer(n), Bool) => Value::Bool(n != 0),
            (ValueRef::Integer(n), _) => Value::from(n),
            (ValueRef::Text(text), Json) => serde_json::from_slice(text)?,
            (ValueRef::Text(text), _) => Value::String(String::from_utf8_lossy(text).into_owned()),
            _ => return Err(StoreError::corrupt(format!("{}.{column}", prepared.table.name))),
        };
        json.insert(property.clone(), value);
    }
    Ok(json)
}

fn prepared(table: &str) -> Result<&'static Prepared, StoreError> {
    PREPARED
        .get(table)
        .ok_or_else(|| StoreError::corrupt(format!("no mirrored table {table}")))
}

/// Turns a typed row into the JSON shape [`write_row`] takes.
pub fn json_row(row: &impl serde::Serialize) -> Result<JsonRow, StoreError> {
    match serde_json::to_value(row)? {
        Value::Object(map) => Ok(map),
        _ => Err(StoreError::corrupt("a row is not an object".to_owned())),
    }
}

/// Reads JSON shaped rows as their contract type.
pub fn typed<T: DeserializeOwned>(rows: Vec<JsonRow>) -> Result<Vec<T>, StoreError> {
    rows.into_iter()
        .map(|row| Ok(serde_json::from_value(Value::Object(row))?))
        .collect()
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;

    fn schema() -> Value {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../../packages/contracts-schema/generated/contracts.schema.json"
        );
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
    }

    /// The contract's name, taken from the check function's type would be nicer; `PulledX` follows the table instead.
    fn contract_columns(schema: &Value, table: &MirrorTable) -> Option<BTreeSet<String>> {
        let own: BTreeSet<String> = table.columns.iter().map(|(name, _)| camel_case(name)).collect();
        let definitions = schema.get("$defs").or_else(|| schema.get("definitions"))?.as_object()?;
        definitions
            .iter()
            .filter(|(id, _)| id.starts_with("Pulled"))
            .filter_map(|(_, definition)| definition.get("properties")?.as_object())
            .map(|properties| properties.keys().cloned().collect::<BTreeSet<_>>())
            .find(|columns| *columns == own)
    }

    #[test]
    fn columns_match_the_contracts() {
        let schema = schema();
        for table in MIRROR {
            assert!(
                contract_columns(&schema, table).is_some(),
                "{}: no pulled contract has exactly these columns",
                table.name
            );
        }
    }

    #[test]
    fn columns_match_the_migrations() {
        let conn = super::super::migrations::in_memory();
        for table in MIRROR {
            let mut statement = conn.prepare("SELECT name FROM pragma_table_info(?1)").unwrap();
            let stored: BTreeSet<String> = statement
                .query_map([table.name], |row| row.get(0))
                .unwrap()
                .collect::<Result<_, _>>()
                .unwrap();
            let own: BTreeSet<String> = table.columns.iter().map(|(name, _)| (*name).to_owned()).collect();
            assert_eq!(stored, own, "{}", table.name);
        }
    }

    #[test]
    fn a_row_comes_back_as_it_went_in() {
        let conn = super::super::migrations::in_memory();
        let row = json_row(&serde_json::json!({
            "id": "a", "module": "m", "enabled": false, "settings": { "depth": [1, null, "x"] },
        }))
        .unwrap();
        write_row(&conn, "module_settings", &row).unwrap();
        assert_eq!(read_rows(&conn, "module_settings", "", []).unwrap(), [row]);
    }

    #[test]
    fn a_value_of_the_wrong_kind_is_refused() {
        let conn = super::super::migrations::in_memory();
        let row = json_row(&serde_json::json!({ "id": "a", "module": "m", "enabled": "yes" })).unwrap();
        assert!(write_row(&conn, "module_settings", &row).is_err());
    }
}
