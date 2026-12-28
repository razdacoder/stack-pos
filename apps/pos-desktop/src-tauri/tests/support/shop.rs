use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use pos_desktop_lib::store::secrets::{KeychainUnavailable, Secrets};
use pos_desktop_lib::sync;
use pos_desktop_lib::till::{Signal, Till};
use pos_types::ids::{OrderId, OrderItemId, OrderItemTaxId, OrderStatusEventId, PaymentId};
use pos_types::tauri::{CommitOrderArgs, SellableItem, SyncStatus, TillStaff};
use pos_types::{ErrorBody, Timestamp};
use serde_json::{Value, json};
use tokio::task::JoinHandle;

#[derive(Default)]
struct Keychain(Mutex<HashMap<String, String>>);

impl Secrets for Keychain {
    fn get(&self, name: &str) -> Result<Option<String>, KeychainUnavailable> {
        Ok(self.0.lock().unwrap().get(name).cloned())
    }

    fn set(&self, name: &str, value: &str) -> Result<(), KeychainUnavailable> {
        self.0.lock().unwrap().insert(name.to_owned(), value.to_owned());
        Ok(())
    }

    fn delete(&self, name: &str) -> Result<(), KeychainUnavailable> {
        self.0.lock().unwrap().remove(name);
        Ok(())
    }
}

/// A computer with the till app on it. Its data folder and keychain outlive a restart of the app.
pub struct Machine {
    folder: PathBuf,
    keychain: Arc<Keychain>,
    signals: Arc<Mutex<Vec<Signal>>>,
    app: Option<(Arc<Till>, JoinHandle<()>)>,
}

impl Machine {
    pub fn new() -> Machine {
        let mut machine = Machine {
            // On the disk, as a till's data is: `/tmp` is often memory, where a save costs nothing.
            folder: PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("till-{}", uuid::Uuid::now_v7())),
            keychain: Arc::default(),
            signals: Arc::default(),
            app: None,
        };
        machine.start();
        machine
    }

    /// Adds a till in the branch, pairs this machine as it, and waits for the first download.
    pub async fn paired(server: &super::Server, network: &super::Network, branch: &str) -> (Machine, String) {
        let (id, code) = server.add_till(branch).await;
        let machine = Machine::new();
        machine.till().pair(&network.url, &code).await.unwrap();
        machine.until("ready", |status| status.ready).await;
        (machine, id)
    }

    pub fn start(&mut self) {
        let secrets: Arc<dyn Secrets> = Arc::clone(&self.keychain) as _;
        let signals = Arc::clone(&self.signals);
        let till = Till::start(self.folder.clone(), secrets, "0.1.0", move |signal| {
            signals.lock().unwrap().push(signal);
        });
        let till = Arc::new(till.unwrap());
        let task = tokio::spawn(sync::run(Arc::clone(&till)));
        self.app = Some((till, task));
    }

    /// Ends the app without telling it.
    pub async fn kill(&mut self) {
        if let Some((till, task)) = self.app.take() {
            task.abort();
            let _ = task.await;
            drop(till);
        }
    }

    pub fn till(&self) -> &Till {
        &self.app.as_ref().expect("the app runs").0
    }

    pub fn signals(&self) -> Vec<Signal> {
        std::mem::take(&mut *self.signals.lock().unwrap())
    }

    pub fn holds_no_data(&self) -> bool {
        let files = std::fs::read_dir(&self.folder).unwrap();
        let left: Vec<_> = files.map(|file| file.unwrap().file_name()).collect();
        left == ["till.lock"] && self.keychain.0.lock().unwrap().is_empty()
    }

    pub async fn status(&self) -> SyncStatus {
        self.till().status().await.unwrap()
    }

    /// Waits for a status, pressing Sync now so no test sits out a backoff.
    pub async fn until(&self, what: &str, done: impl Fn(&SyncStatus) -> bool) -> SyncStatus {
        for _ in 0..200 {
            let status = self.status().await;
            if done(&status) {
                return status;
            }
            self.till().sync_now().await.unwrap();
            tokio::time::sleep(Duration::from_millis(150)).await;
        }
        panic!("never became {what}: {:?}", self.status().await);
    }

    /// Waits until everything is sent and every order here is the server's version.
    pub async fn until_settled(&self) {
        for _ in 0..200 {
            self.until("sent", |status| status.unsent_sales.get() == 0).await;
            if !self.till().with_store(|store| store.has_refresh()).await.unwrap() {
                return;
            }
            self.till().sync_now().await.unwrap();
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        panic!("the orders never came back");
    }

    /// Pulls until this holds.
    pub async fn until_store<R: Send + 'static>(
        &self,
        what: &str,
        find: impl Fn(&mut pos_desktop_lib::store::Store) -> Option<R> + Clone + Send + 'static,
    ) -> R {
        for _ in 0..200 {
            let find = find.clone();
            if let Some(found) = self.till().with_store(move |store| Ok(find(store))).await.unwrap() {
                return found;
            }
            self.till().sync_now().await.unwrap();
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        panic!("never saw {what}");
    }

    /// The person logged in. Logs in the first cashier or manager when nobody is.
    pub async fn seller(&self) -> TillStaff {
        let till = self.till();
        if let Some(person) = till.with_store(|store| store.current_staff()).await.unwrap() {
            return person;
        }
        let staff = till.with_store(|store| store.list_staff()).await.unwrap().staff;
        let person = staff.into_iter().find(|person| person.role_key != "owner").unwrap();
        till.log_in(person.user_id, pin_of(&person.name).to_owned())
            .await
            .unwrap()
    }

    /// The first item for sale and whoever sells it.
    pub async fn counter(&self) -> (SellableItem, TillStaff) {
        let till = self.till();
        let items = till.with_store(|store| store.sellable_items()).await.unwrap().items;
        let water = items
            .into_iter()
            .find(|item| item.sku.as_deref() == Some("WATER-75"))
            .unwrap();
        (water, self.seller().await)
    }

    /// Sells one item for cash.
    pub async fn sell(&self) -> OrderId {
        self.commit(cash_sale).await.unwrap()
    }

    /// Cash sales of one item, ready to save.
    pub async fn sales(&self, count: usize) -> Vec<CommitOrderArgs> {
        let (item, staff) = self.counter().await;
        let branch = self.status().await.till.unwrap().branch_id.to_string();
        (0..count).map(|_| cash_sale(&branch, &item, &staff)).collect()
    }

    /// Saves an order that stays open.
    pub async fn open(&self) -> OrderId {
        self.commit(open_order).await.unwrap()
    }

    async fn commit(
        &self,
        make: impl Fn(&str, &SellableItem, &TillStaff) -> CommitOrderArgs,
    ) -> Result<OrderId, ErrorBody> {
        let (item, staff) = self.counter().await;
        let branch = self.status().await.till.unwrap().branch_id.to_string();
        let order = make(&branch, &item, &staff);
        let id = order.order_id;
        self.till().commit(order).await.map(|_| id)
    }
}

/// The PIN of someone in the dev shop (`apps/api/scripts/dev-shop.mjs`).
pub fn pin_of(name: &str) -> &'static str {
    match name.split(' ').next() {
        Some("Ada") => "482915",
        Some("Musa") => "573820",
        Some("Bola") => "260713",
        Some("Chidi") => "915306",
        _ => panic!("{name} is not in the dev shop"),
    }
}

impl Drop for Machine {
    fn drop(&mut self) {
        if let Some((_, task)) = self.app.take() {
            task.abort();
        }
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

pub fn args(order: OrderId, steps: &[Value]) -> CommitOrderArgs {
    serde_json::from_value(json!({ "orderId": order, "steps": steps })).unwrap()
}

fn transition(order: OrderId, staff: &TillStaff, from: Option<&str>, to: &str) -> Value {
    let mut transition = json!({ "id": OrderStatusEventId::new(), "orderId": order, "to": to,
        "occurredAt": Timestamp::now(), "userId": staff.user_id, "overrides": [], "automatic": from.is_some() });
    if let Some(from) = from {
        transition["from"] = from.into();
    }
    transition
}

/// One bottle of water, saved and left open. Its price carries 7.5% tax on top.
pub fn open_order(branch: &str, item: &SellableItem, staff: &TillStaff) -> CommitOrderArgs {
    let (order, line) = (OrderId::new(), OrderItemId::new());
    let price = item.unit_price.minor();
    let tax = &item.taxes[0];
    assert_eq!(
        (price * 75 % 1000, tax.inclusive),
        (0, false),
        "the seed's water has a whole tax amount"
    );
    let (tax_amount, now) = (price * 75 / 1000, Timestamp::now());
    let rows = json!({
        "order": { "id": order, "kind": "sale", "module": "retail", "branchId": branch, "userId": staff.user_id,
            "subtotal": price, "discountTotal": 0, "taxTotal": tax_amount, "total": price + tax_amount,
            "pricingVersion": 1, "occurredAt": now },
        "items": [{ "id": line, "lineNo": 1, "variantId": item.variant_id, "productId": item.product_id,
            "productName": item.product_name, "unit": item.unit, "unitPrice": price, "quantityMilli": 1000,
            "lineSubtotal": price, "lineDiscount": 0, "lineTax": tax_amount, "lineTotal": price + tax_amount }],
        "modifiers": [],
        "taxes": [{ "id": OrderItemTaxId::new(), "orderItemId": line, "taxRateId": tax.tax_rate_id,
            "name": tax.name, "rateBp": 750, "inclusive": false, "amount": tax_amount }],
        "discounts": [],
    });
    let saved = json!({ "type": "order.saved", "phase": "open",
        "payload": { "order": rows, "transition": transition(order, staff, None, "open") } });
    args(order, &[saved])
}

/// The steps that pay an open order in cash and complete it.
fn settle(order: OrderId, staff: &TillStaff, amount: i64) -> [Value; 2] {
    [
        json!({ "type": "payment.recorded", "payload": { "payment": { "id": PaymentId::new(), "orderId": order,
            "method": "cash", "amount": amount, "status": "succeeded", "userId": staff.user_id,
            "occurredAt": Timestamp::now() } } }),
        json!({ "type": "order.moved", "phase": "completed",
            "payload": { "transition": transition(order, staff, Some("open"), "completed") } }),
    ]
}

/// One bottle of water, saved, paid in cash and completed.
pub fn cash_sale(branch: &str, item: &SellableItem, staff: &TillStaff) -> CommitOrderArgs {
    let mut sale = open_order(branch, item, staff);
    let total = sale.steps[0].payload["order"]["order"]["total"].as_i64().unwrap();
    let paid = args(sale.order_id, &settle(sale.order_id, staff, total));
    sale.steps.extend(paid.steps);
    sale
}

impl Machine {
    /// Pays an open order in cash and completes it.
    pub async fn settle(&self, order: OrderId) {
        let (_, staff) = self.counter().await;
        let stored = self
            .till()
            .with_store(move |store| store.get_order(order))
            .await
            .unwrap();
        let steps = settle(order, &staff, stored.summary.total.minor());
        self.till().commit(args(order, &steps)).await.unwrap();
    }

    /// Edits the order's note on top of the revision this till has.
    pub async fn edit(&self, order: OrderId, note: &str) -> Result<(), ErrorBody> {
        let (_, staff) = self.counter().await;
        let stored = self
            .till()
            .with_store(move |store| store.get_order(order))
            .await
            .unwrap();
        let mut rows = serde_json::to_value(&stored.rows).unwrap();
        rows["order"]["note"] = note.into();
        let payload = json!({ "order": rows, "baseRevision": stored.summary.revision, "userId": staff.user_id });
        let step = json!({ "type": "order.edited", "payload": payload });
        self.till().commit(args(order, &[step])).await.map(drop)
    }

    pub async fn order(&self, order: OrderId) -> pos_types::tauri::TillOrder {
        self.till()
            .with_store(move |store| store.get_order(order))
            .await
            .unwrap()
    }
}
