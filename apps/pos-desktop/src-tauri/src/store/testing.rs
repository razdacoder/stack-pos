//! Sample data for this crate's tests: a paired store with a small catalog, and a cash sale to commit.

use pos_types::ids::{
    BranchId, BusinessId, OrderId, OrderItemId, OrderItemTaxId, OrderStatusEventId, PaymentId, ProductId, RoleId,
    TaxRateId, TillId, UserId, VariantId,
};
use pos_types::sync::PairTillResponse;
use pos_types::tauri::CommitOrderArgs;
use serde_json::{Value, json};

use super::{JsonRow, PulledChanges, Store, migrations, mirror_table};

pub const EPOCH: &str = "epoch-1";
pub const AT: &str = "2026-12-24T10:15:30.123Z";

pub fn paired_as(code: &str, branch: BranchId) -> PairTillResponse {
    serde_json::from_value(json!({
        "tillId": TillId::new(), "tillCode": code, "tillName": "Front", "branchId": branch, "serverTime": AT,
    }))
    .unwrap()
}

/// An unpaired store in memory.
pub fn empty_store() -> Store {
    Store::from_connection(migrations::in_memory()).unwrap()
}

impl Store {
    /// The role with this key.
    pub fn role_id(&self, key: &str) -> RoleId {
        let id: String = self
            .conn
            .query_row("SELECT id FROM roles WHERE key = ?1", [key], |row| row.get(0))
            .unwrap();
        id.parse().unwrap()
    }
}

/// A paired store that saved its first download.
pub struct Shop {
    pub store: Store,
    pub branch: BranchId,
    pub user: UserId,
}

pub fn row(table: &str, value: Value) -> (&'static str, JsonRow) {
    let table = mirror_table(table).unwrap();
    table.check(&value).unwrap();
    let Value::Object(row) = value else {
        panic!("not an object")
    };
    (table.name, row)
}

/// The rows every shop starts with.
pub fn catalog(branch: BranchId, user: UserId) -> Vec<(&'static str, JsonRow)> {
    let (role, product, tax) = (RoleId::new(), ProductId::new(), TaxRateId::new());
    let variant = |name: &str, price: i64| {
        json!({ "id": VariantId::new(), "productId": product, "name": name,
        "price": price, "unit": "each", "isDefault": false, "sortOrder": price })
    };
    vec![
        row(
            "business",
            json!({ "id": BusinessId::new(), "singleton": true, "name": "Mama's", "primaryModule": "sample",
                "currencyCode": "NGN", "currencyMinorUnitDigits": 2, "timezone": "Africa/Lagos", "pullEpoch": EPOCH,
                "locale": "en-NG" }),
        ),
        row(
            "roles",
            json!({ "id": role, "key": "cashier", "name": "Cashier", "permissions": ["orders.process"],
                "isSystem": true }),
        ),
        row(
            "users",
            json!({ "id": user, "roleId": role, "name": "Ada", "pinHash": "secret-hash" }),
        ),
        row("user_branches", json!({ "userId": user, "branchId": branch })),
        row(
            "tax_rates",
            json!({ "id": tax, "name": "VAT", "rateBp": 750, "inclusive": false }),
        ),
        row(
            "products",
            json!({ "id": product, "name": "Zobo", "trackStock": false }),
        ),
        row("product_tax_rates", json!({ "productId": product, "taxRateId": tax })),
        row("variants", variant("Small", 500)),
        row("variants", variant("Large", 900)),
    ]
}

impl Default for Shop {
    fn default() -> Shop {
        Shop::new()
    }
}

impl Shop {
    pub fn new() -> Shop {
        let (branch, user) = (BranchId::new(), UserId::new());
        let mut store = empty_store();
        store
            .become_till(&paired_as("T01", branch), "http://localhost:3000/")
            .unwrap();
        let mut shop = Shop { store, branch, user };
        shop.pull(full(catalog(branch, user)));
        shop.store.act_as(user);
        shop
    }

    pub fn till_id(&self) -> TillId {
        self.store.identity().unwrap().unwrap().till_id
    }

    pub fn pull(&mut self, changes: PulledChanges) -> super::Applied {
        let start = self.store.pull_start().unwrap();
        self.store.apply_pull(&start, &changes).unwrap()
    }

    /// A cash sale of one item: saved, paid and completed.
    pub fn sale(&self, order: OrderId) -> CommitOrderArgs {
        let mut steps = vec![self.saved(order)];
        steps.push(json!({ "type": "payment.recorded", "payload": { "payment": {
            "id": PaymentId::new(), "orderId": order, "method": "cash", "amount": 538, "status": "succeeded",
            "userId": self.user, "occurredAt": AT } } }));
        steps.push(json!({ "type": "order.moved", "phase": "completed", "payload": {
            "transition": self.transition(order, Some("open"), "completed") } }));
        args(order, &steps)
    }

    /// An order that stays open.
    pub fn open_order(&self, order: OrderId) -> CommitOrderArgs {
        args(order, &[self.saved(order)])
    }

    fn saved(&self, order: OrderId) -> Value {
        json!({ "type": "order.saved", "phase": "open", "payload": {
            "order": self.rows(order, OrderItemId::new()), "transition": self.transition(order, None, "open") } })
    }

    pub fn transition(&self, order: OrderId, from: Option<&str>, to: &str) -> Value {
        let mut transition = json!({ "id": OrderStatusEventId::new(), "orderId": order, "to": to, "occurredAt": AT,
            "userId": self.user, "overrides": [], "automatic": false });
        if let Some(from) = from {
            transition["from"] = from.into();
        }
        transition
    }

    /// One line at 5.00 with 7.5% tax.
    pub fn rows(&self, order: OrderId, item: OrderItemId) -> Value {
        json!({
            "order": { "id": order, "kind": "sale", "module": "sample", "branchId": self.branch, "userId": self.user,
                "subtotal": 500, "discountTotal": 0, "taxTotal": 38, "total": 538, "note": "ring twice",
                "occurredAt": AT },
            "items": [{ "id": item, "lineNo": 1, "productName": "Zobo", "unit": "each", "unitPrice": 500,
                "quantityMilli": 1000, "lineSubtotal": 500, "lineDiscount": 0, "lineTax": 38, "lineTotal": 538 }],
            "modifiers": [],
            "taxes": [{ "id": OrderItemTaxId::new(), "orderItemId": item, "taxRateId": TaxRateId::new(),
                "name": "VAT", "rateBp": 750, "inclusive": false, "amount": 38 }],
            "discounts": [],
        })
    }

    /// The server's row for an order of this shop.
    pub fn server_order(&self, order: OrderId, status: &str, revision: i64) -> (&'static str, JsonRow) {
        row(
            "orders",
            json!({ "id": order, "kind": "sale", "module": "sample", "status": status, "branchId": self.branch,
                "tillId": self.till_id(), "tillCode": "T01", "userId": self.user, "orderSeq": 1, "subtotal": 500,
                "discountTotal": 0, "taxTotal": 38, "total": 538, "pricingVersion": 1, "paidTotal": 0,
                "occurredAt": AT, "heldByTillId": self.till_id(), "revision": revision }),
        )
    }

    pub fn status(&self, order: OrderId) -> String {
        self.store.get_order(order).unwrap().summary.status
    }

    /// Sends everything waiting to a server that takes it all.
    pub fn send_all(&mut self) {
        self.send("applied");
    }

    pub fn send(&mut self, outcome: &str) {
        let batch = self
            .store
            .next_batch(&std::collections::BTreeSet::new())
            .unwrap()
            .unwrap();
        let results: Vec<Value> = batch
            .events
            .iter()
            .map(|event| json!({ "eventId": event.id, "outcome": outcome }))
            .collect();
        let answer = json!({ "results": results, "orders": [], "epoch": EPOCH, "serverTime": AT });
        self.store
            .confirm(&batch, &serde_json::from_value(answer).unwrap())
            .unwrap();
    }
}

pub fn args(order: OrderId, steps: &[Value]) -> CommitOrderArgs {
    serde_json::from_value(json!({ "orderId": order, "steps": steps })).unwrap()
}

pub fn full(rows: Vec<(&'static str, JsonRow)>) -> PulledChanges {
    PulledChanges {
        full: true,
        ..changes(rows)
    }
}

pub fn changes(rows: Vec<(&'static str, JsonRow)>) -> PulledChanges {
    PulledChanges {
        epoch: EPOCH.to_owned(),
        full: false,
        cursor: "10".to_owned(),
        orders: Vec::new(),
        rows,
    }
}
