//! The till with fake printers on real connections (spec 0010, *Critical test scenarios*).

use std::sync::{Arc, Mutex};
use std::time::Duration;

use pos_types::InstalledPrinter;
use pos_types::ids::{OrderId, UserId};
use pos_types::open::TillState;
use pos_types::tauri::{PrintOutcome, PrinterSettings, ReceiptDocument};
use printing::escpos::Pin;
use printing::read_back::Seen;
use serde_json::{Value, json};

use super::{SystemPrinters, Waits};
use crate::store::StoreError;
use crate::store::secrets::{DEVICE_TOKEN, MemorySecrets, Secrets};
use crate::store::testing::{self, Shop, changes, full, row};
use crate::till::Till;

#[path = "../../tests/support/printer.rs"]
#[allow(dead_code)]
mod fake;
use fake::{FakePrinter, Mood};

const QUICK: Waits = Waits {
    connect: Duration::from_millis(300),
    write: Duration::from_millis(500),
    state: Duration::from_millis(100),
    printed: Duration::from_millis(400),
};

/// Stands in for the printers of the system.
#[derive(Default)]
struct FakeSystem {
    paused: Mutex<bool>,
    /// Takes nothing, as when the spooler is stopped.
    broken: Mutex<bool>,
    got: Mutex<Vec<u8>>,
}

impl SystemPrinters for FakeSystem {
    fn list(&self) -> Result<Vec<InstalledPrinter>, String> {
        Ok(vec![InstalledPrinter {
            is_default: true,
            name: "Till".to_owned(),
        }])
    }

    fn is_ready(&self, name: &str) -> bool {
        name == "Till" && !*self.paused.lock().unwrap()
    }

    fn send(&self, _name: &str, bytes: &[u8]) -> Result<(), String> {
        if *self.broken.lock().unwrap() {
            return Err("the spooler is stopped".to_owned());
        }
        self.got.lock().unwrap().extend(bytes);
        Ok(())
    }
}

/// A paired till on a real disk, with an owner logged in.
struct Desk {
    till: Arc<Till>,
    system: Arc<FakeSystem>,
    secrets: Arc<MemorySecrets>,
    shop: Shop,
    cashier: UserId,
    folder: std::path::PathBuf,
}

impl Drop for Desk {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

fn code(error: &StoreError) -> String {
    error.to_body().code.to_string()
}

fn receipt() -> ReceiptDocument {
    serde_json::from_value(json!({ "copyLabel": "COPY", "blocks": [
        { "type": "text", "text": "Mama's", "align": "center", "size": "normal", "bold": true },
        { "type": "pair", "start": "TOTAL", "end": "₦5.38", "size": "large", "bold": true },
    ] }))
    .unwrap()
}

fn settings(connection: Value) -> PrinterSettings {
    serde_json::from_value(
        json!({ "connection": connection, "dots": 576, "mode": "picture", "cutter": true,
        "drawer": "pin2", "autoPrint": true }),
    )
    .unwrap()
}

fn network(printer: &FakePrinter) -> PrinterSettings {
    settings(json!({ "type": "network", "host": "127.0.0.1", "port": printer.port }))
}

async fn start(folder: &std::path::Path, secrets: &Arc<MemorySecrets>, system: &Arc<FakeSystem>) -> Arc<Till> {
    let till = Till::start_with(
        folder.to_owned(),
        Arc::clone(secrets) as _,
        "0.1.0",
        |_| {},
        Arc::clone(system) as _,
        QUICK,
    );
    let till = Arc::new(till.unwrap());
    till.ensure_store().await.unwrap();
    till
}

impl Desk {
    async fn open() -> Desk {
        let folder = std::env::temp_dir().join(format!("stackpos-print-{}", uuid::Uuid::now_v7()));
        let system = Arc::new(FakeSystem::default());
        let secrets = Arc::<MemorySecrets>::default();
        secrets.set(DEVICE_TOKEN, "spt_x").unwrap();
        let till = start(&folder, &secrets, &system).await;
        let (shop, cashier) = (Shop::new(), UserId::new());
        let (branch, owner) = (shop.branch, shop.user);
        till.with_store(move |store| {
            store.become_till(&testing::paired_as("T01", branch), "http://localhost:1/")?;
            let start = store.pull_start()?;
            store.apply_pull(&start, &full(testing::catalog(branch, owner)))?;
            // The owner may do everything; the cashier only sells.
            let role = pos_types::ids::RoleId::new();
            let staff = changes(vec![
                row(
                    "branches",
                    json!({ "id": branch, "name": "Main", "code": "MAIN", "address": "1 Marina" }),
                ),
                row(
                    "roles",
                    json!({ "id": role, "key": "owner", "name": "Owner", "isSystem": true,
                    "permissions": ["orders.process", "tills.manage", "drawer.open"] }),
                ),
                row(
                    "users",
                    json!({ "id": owner, "roleId": role, "name": "Ada", "pinHash": "secret-hash" }),
                ),
                row(
                    "users",
                    json!({ "id": cashier, "roleId": cashier_role(store), "name": "Bisi",
                    "pinHash": "secret-hash" }),
                ),
                row("user_branches", json!({ "userId": cashier, "branchId": branch })),
            ]);
            store.apply_pull(&start, &staff)?;
            store.act_as(owner);
            Ok(())
        })
        .await
        .unwrap();
        Desk {
            till,
            system,
            secrets,
            shop,
            cashier,
            folder,
        }
    }

    /// Closes the app and starts it again on the same files. Nobody is logged in after it.
    async fn restart(mut self) -> Desk {
        // Taken out first, because dropping a desk removes its folder.
        let folder = std::mem::take(&mut self.folder);
        let shop = std::mem::take(&mut self.shop);
        let (system, secrets, cashier) = (Arc::clone(&self.system), Arc::clone(&self.secrets), self.cashier);
        drop(self);
        let till = start(&folder, &secrets, &system).await;
        Desk {
            till,
            system,
            secrets,
            shop,
            cashier,
            folder,
        }
    }

    async fn with(printer: &FakePrinter) -> Desk {
        let desk = Desk::open().await;
        desk.till.save_printer_settings(network(printer)).await.unwrap();
        desk
    }

    /// Saves a sale as if it were made now.
    async fn sell(&self) -> OrderId {
        self.sell_at(&pos_types::Timestamp::now().to_string(), "cash").await
    }

    async fn sell_at(&self, at: &str, method: &str) -> OrderId {
        let order = OrderId::new();
        let args = serde_json::to_string(&self.shop.sale(order)).unwrap();
        let args = args
            .replace(testing::AT, at)
            .replace("\"cash\"", &format!("\"{method}\""));
        let args = serde_json::from_str(&args).unwrap();
        self.till.commit(args).await.unwrap();
        order
    }

    async fn act_as(&self, user: UserId) {
        self.till
            .with_store(move |store| {
                store.act_as(user);
                Ok(())
            })
            .await
            .unwrap();
    }

    async fn unsent_events(&self) -> Vec<pos_types::sync::TillEvent> {
        let batch = self
            .till
            .with_store(|store| store.next_batch(&Default::default()))
            .await;
        batch.unwrap().map(|batch| batch.events).unwrap_or_default()
    }

    /// Sends everything, and downloads the orders again as the server does after each push.
    async fn sync(&self) {
        let branch = self.shop.branch;
        self.till
            .with_store(move |store| {
                while let Some(batch) = store.next_batch(&Default::default())? {
                    let results: Vec<_> = batch
                        .events
                        .iter()
                        .map(|event| json!({ "eventId": event.id, "outcome": "applied" }))
                        .collect();
                    let answer = json!({ "results": results, "orders": [], "epoch": testing::EPOCH,
                        "serverTime": testing::AT });
                    store.confirm(&batch, &serde_json::from_value(answer).unwrap())?;
                }
                let start = store.pull_start()?;
                let mut answer = changes(Vec::new());
                for order in &start.refresh {
                    let stored = serde_json::to_value(store.get_order(*order)?).unwrap();
                    let mut head = stored["rows"]["order"].clone();
                    for (key, value) in stored["summary"].as_object().unwrap() {
                        if !["orderId", "unsent"].contains(&key.as_str()) {
                            head[key] = value.clone();
                        }
                    }
                    head["tillId"] = json!(store.identity()?.unwrap().till_id);
                    head["branchId"] = json!(branch);
                    answer.rows.push(row("orders", head));
                    answer.orders.push((*order, pos_types::open::PulledOrderState::Sent));
                }
                store.apply_pull(&start, &answer).map(drop)
            })
            .await
            .unwrap();
    }

    async fn print(&self, order: OrderId) -> Result<super::Printed, StoreError> {
        self.till.print_receipt(order, receipt()).await
    }
}

fn cashier_role(store: &crate::store::Store) -> pos_types::ids::RoleId {
    store.role_id("cashier")
}

#[tokio::test]
async fn a_cash_sale_opens_the_drawer_once_then_prints() {
    let printer = FakePrinter::start(Mood::Fine);
    let desk = Desk::with(&printer).await;
    let order = desk.sell().await;
    // Asked together, as the screen does.
    let (opened, printed) = tokio::join!(desk.till.open_drawer_for_sale(order), desk.print(order));
    assert!(opened.unwrap());
    let printed = printed.unwrap();
    assert_eq!((printed.outcome, printed.copy), (PrintOutcome::Printed, false));
    assert_eq!(printer.after_cuts(1), ["pulse", "picture", "cut"]);
    assert!(!desk.till.open_drawer_for_sale(order).await.unwrap(), "only once");
    // A sync writes the order again; what happened on paper stays known.
    desk.sync().await;
    assert!(!desk.till.open_drawer_for_sale(order).await.unwrap());
    assert!(desk.print(order).await.unwrap().copy);
    assert_eq!(printer.after_cuts(2), ["pulse", "picture", "cut", "picture", "cut"]);
}

#[tokio::test]
async fn two_quick_presses_give_one_original_and_one_copy() {
    let printer = FakePrinter::start(Mood::Fine);
    let desk = Desk::with(&printer).await;
    let order = desk.sell().await;
    let (first, second) = tokio::join!(desk.print(order), desk.print(order));
    let mut copies = [first.unwrap().copy, second.unwrap().copy];
    copies.sort_unstable();
    assert_eq!(copies, [false, true]);
}

#[tokio::test]
async fn each_trouble_has_its_name_and_a_retry_is_no_copy() {
    let printer = FakePrinter::start(Mood::Fine);
    let desk = Desk::with(&printer).await;
    let order = desk.sell().await;
    for (mood, problem) in [
        (Mood::NoPaper, "printer_no_paper"),
        (Mood::CoverOpen, "printer_cover_open"),
        (Mood::Faulty, "printer_error"),
    ] {
        printer.set(mood);
        assert_eq!(code(&desk.print(order).await.unwrap_err()), problem);
        assert_eq!(code(&desk.till.open_drawer_for_sale(order).await.unwrap_err()), problem);
    }
    printer.set(Mood::RunsOut);
    assert_eq!(code(&desk.print(order).await.unwrap_err()), "printer_no_paper");
    let words = printer.words();
    assert!(!words.contains(&"pulse"), "a printer in trouble gets no pulse");
    assert_eq!(words.last(), Some(&"clear"), "the rest must not come out later");
    printer.set(Mood::Fine);
    printer.forget();
    assert!(desk.till.open_drawer_for_sale(order).await.unwrap());
    assert!(!desk.print(order).await.unwrap().copy);
    assert!(desk.print(order).await.unwrap().copy);
    assert_eq!(printer.after_cuts(2), ["pulse", "picture", "cut", "picture", "cut"]);
}

#[tokio::test]
async fn a_printer_that_is_off_fails_and_a_silent_or_hanging_one_was_sent_it() {
    let desk = Desk::open().await;
    // Port 1 is never open. A port we just closed could already be the printer of another test.
    let off = settings(json!({ "type": "network", "host": "127.0.0.1", "port": 1 }));
    desk.till.save_printer_settings(off).await.unwrap();
    let order = desk.sell().await;
    assert_eq!(code(&desk.print(order).await.unwrap_err()), "printer_unreachable");
    assert_eq!(
        code(&desk.till.open_drawer_for_sale(order).await.unwrap_err()),
        "printer_unreachable"
    );
    for mood in [Mood::Silent, Mood::Hangs] {
        let printer = FakePrinter::start(mood);
        desk.till.save_printer_settings(network(&printer)).await.unwrap();
        assert_eq!(desk.print(order).await.unwrap().outcome, PrintOutcome::Sent, "{mood:?}");
    }
    let status = desk.till.status().await.unwrap();
    assert_eq!((status.state, status.unsent_sales.get()), (TillState::Active, 1));
}

#[tokio::test]
async fn only_a_sale_of_just_now_needs_no_login() {
    let printer = FakePrinter::start(Mood::Fine);
    let desk = Desk::with(&printer).await;
    let (fresh, old) = (
        desk.sell().await,
        desk.sell_at("2026-01-02T10:00:00.000Z", "cash").await,
    );
    let card = desk.sell_at(&pos_types::Timestamp::now().to_string(), "card").await;
    assert!(!desk.till.open_drawer_for_sale(old).await.unwrap());
    assert!(!desk.till.open_drawer_for_sale(card).await.unwrap());
    assert!(!desk.till.open_drawer_for_sale(OrderId::new()).await.unwrap());
    desk.till.log_out().await.unwrap();
    assert!(desk.till.open_drawer_for_sale(fresh).await.unwrap());
    let facts = desk.till.receipt_facts(fresh).await.unwrap();
    assert_eq!(
        (
            facts.business_name.as_str(),
            facts.seller_name.as_deref(),
            facts.branch.address.as_deref()
        ),
        ("Mama's", Some("Ada"), Some("1 Marina"))
    );
    assert_eq!((facts.timezone.as_str(), facts.has_logo), ("Africa/Lagos", false));
    desk.print(fresh).await.unwrap();
    for order in [fresh, old] {
        assert_eq!(code(&desk.print(order).await.unwrap_err()), "not_logged_in");
        assert_eq!(
            code(&desk.till.receipt_facts(order).await.unwrap_err()),
            "not_logged_in"
        );
    }
    desk.act_as(desk.cashier).await;
    assert!(desk.print(fresh).await.unwrap().copy);
    assert_eq!(code(&desk.print(OrderId::new()).await.unwrap_err()), "order_missing");
}

#[tokio::test]
async fn a_cashier_may_test_but_not_change_or_open() {
    let printer = FakePrinter::start(Mood::Fine);
    let desk = Desk::with(&printer).await;
    desk.act_as(desk.cashier).await;
    let till = &desk.till;
    let refused = [
        till.save_printer_settings(network(&printer)).await.map(drop),
        till.test_print(receipt(), Some(network(&printer))).await.map(drop),
        till.open_drawer().await,
    ];
    for result in refused {
        assert_eq!(code(&result.unwrap_err()), "permission_missing");
    }
    assert!(printer.words().is_empty() && desk.unsent_events().await.is_empty());
    assert_eq!(till.test_print(receipt(), None).await.unwrap(), PrintOutcome::Printed);
    assert_eq!(till.find_printers().await.unwrap().system[0].name, "Till");
    till.log_out().await.unwrap();
    assert_eq!(
        code(&till.test_print(receipt(), None).await.unwrap_err()),
        "not_logged_in"
    );
    assert_eq!(code(&till.find_printers().await.unwrap_err()), "not_logged_in");
}

#[tokio::test]
async fn an_opened_drawer_leaves_a_record_that_is_no_sale() {
    let printer = FakePrinter::start(Mood::Fine);
    let desk = Desk::with(&printer).await;
    desk.till.open_drawer().await.unwrap();
    printer.set(Mood::NoPaper);
    assert_eq!(code(&desk.till.open_drawer().await.unwrap_err()), "printer_no_paper");
    assert_eq!(printer.words(), ["pulse"]);
    let events = desk.unsent_events().await;
    assert_eq!(events.len(), 2, "it also says who asked when nothing opened");
    assert_eq!(
        (events[0].entity.as_str(), events[0].type_.as_str()),
        ("drawer_opening", "drawer.opened")
    );
    assert_eq!(events[0].payload["userId"], json!(desk.shop.user));
    let status = desk.till.status().await.unwrap();
    assert_eq!((status.unsent_sales.get(), status.oldest_unsent_at), (0, None));

    // Switched off, it keeps the record until it is sent, and prints nothing more.
    desk.till.with_store(|store| store.lock()).await.unwrap();
    assert!(desk.till.wipe().await.is_err(), "a record still waits");
    for result in [
        desk.till.open_drawer().await,
        desk.till.test_print(receipt(), None).await.map(drop),
        desk.till.open_drawer_for_sale(OrderId::new()).await.map(drop),
        desk.till.find_printers().await.map(drop),
    ] {
        assert_eq!(code(&result.unwrap_err()), "till_locked");
    }
    let kept = desk.till.with_store(|store| store.printer_settings()).await.unwrap();
    assert!(kept.is_none());
    desk.till
        .with_store(|store| {
            let batch = store.next_batch(&Default::default())?.unwrap();
            let results: Vec<_> = batch
                .events
                .iter()
                .map(|event| json!({ "eventId": event.id, "outcome": "applied" }))
                .collect();
            let answer = json!({ "results": results, "orders": [], "epoch": "e", "serverTime": testing::AT });
            store.confirm(&batch, &serde_json::from_value(answer).unwrap())?;
            assert!(!store.has_refresh()?, "a drawer record is no order to fetch");
            Ok(())
        })
        .await
        .unwrap();
    desk.till.wipe().await.unwrap();
}

/// AC-7, AC-10, AC-12, AC-14.
#[tokio::test]
async fn a_restart_prints_nothing_by_itself_and_remembers_what_is_on_paper() {
    let printer = FakePrinter::start(Mood::NoPaper);
    let desk = Desk::with(&printer).await;
    let order = desk.sell().await;
    assert_eq!(code(&desk.print(order).await.unwrap_err()), "printer_no_paper");
    printer.set(Mood::Fine);
    printer.forget();

    let desk = desk.restart().await;
    desk.act_as(desk.shop.user).await;
    let kept = desk.till.with_store(|store| store.printer_settings()).await.unwrap();
    assert_eq!(kept, Some(network(&printer)));
    // This test print would come after anything the till still held.
    desk.till.test_print(receipt(), None).await.unwrap();
    assert_eq!(printer.after_cuts(1), ["picture", "cut"]);
    assert!(desk.till.open_drawer_for_sale(order).await.unwrap());
    assert!(!desk.print(order).await.unwrap().copy, "the failed one was no print");

    let desk = desk.restart().await;
    desk.act_as(desk.shop.user).await;
    assert!(!desk.till.open_drawer_for_sale(order).await.unwrap(), "opened before");
    assert!(desk.print(order).await.unwrap().copy);
}

/// AC-7, AC-16.
#[tokio::test]
async fn pairing_again_keeps_the_printer_and_the_waiting_drawer_record() {
    let printer = FakePrinter::start(Mood::Fine);
    let desk = Desk::with(&printer).await;
    desk.till.open_drawer().await.unwrap();
    let branch = desk.shop.branch;
    let old = desk
        .till
        .with_store(move |store| {
            let old = store.identity()?.unwrap().till_id;
            store.keep_identity("spt_old")?;
            store.become_till(&testing::paired_as("T02", branch), "http://localhost:1/")?;
            Ok(old)
        })
        .await
        .unwrap();
    desk.act_as(desk.shop.user).await;
    let kept = desk.till.with_store(|store| store.printer_settings()).await.unwrap();
    assert_eq!(kept, Some(network(&printer)));
    let batch = desk
        .till
        .with_store(|store| store.next_batch(&Default::default()))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(batch.till_id, old, "it was opened at the till it was then");
    assert_eq!(batch.events[0].type_.as_str(), "drawer.opened");
    let status = desk.till.status().await.unwrap();
    assert_eq!(status.unsent_sales.get(), 0);
}

/// AC-9.
#[tokio::test]
async fn the_next_sale_is_saved_while_a_receipt_still_prints() {
    let printer = FakePrinter::start(Mood::Hangs);
    let desk = Desk::with(&printer).await;
    let first = desk.sell().await;
    let till = Arc::clone(&desk.till);
    let printing = tokio::spawn(async move { till.print_receipt(first, receipt()).await });
    // Its bytes are on the way, and the printer never says it is through.
    while printer.raw().is_empty() {
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    desk.sell().await;
    assert!(!printing.is_finished(), "the sale did not wait for the printer");
    printing.await.unwrap().unwrap();
    let status = desk.till.status().await.unwrap();
    assert_eq!(status.unsent_sales.get(), 2);
}

/// AC-5, AC-7.
#[tokio::test]
async fn the_mode_the_cutter_and_the_drawer_pin_are_used() {
    let printer = FakePrinter::start(Mood::Fine);
    let desk = Desk::open().await;
    let mut chosen = network(&printer);
    chosen.mode = pos_types::tauri::PrintMode::Text;
    chosen.cutter = false;
    chosen.drawer = pos_types::DrawerPin::Pin5;
    desk.till.save_printer_settings(chosen).await.unwrap();
    let order = desk.sell().await;
    assert!(desk.till.open_drawer_for_sale(order).await.unwrap());
    assert_eq!(desk.print(order).await.unwrap().outcome, PrintOutcome::Printed);
    let done = printer.done();
    assert_eq!(done.first(), Some(&Seen::Pulse(Pin::Five)));
    let is_total = |one: &Seen| matches!(one, Seen::Line(line) if line.contains("TOTAL"));
    assert!(done.iter().any(is_total));
    assert!(!done.iter().any(|one| matches!(one, Seen::Cut | Seen::Picture(_))));
}

#[tokio::test]
async fn with_no_printer_or_no_drawer_nothing_opens() {
    let desk = Desk::open().await;
    let order = desk.sell().await;
    assert!(!desk.till.open_drawer_for_sale(order).await.unwrap());
    assert_eq!(code(&desk.till.open_drawer().await.unwrap_err()), "no_drawer");
    assert_eq!(code(&desk.print(order).await.unwrap_err()), "no_printer");
    assert_eq!(
        code(&desk.till.test_print(receipt(), None).await.unwrap_err()),
        "no_printer"
    );
    let mut without = settings(json!({ "type": "system", "name": "Till" }));
    without.drawer = pos_types::DrawerPin::None;
    desk.till.save_printer_settings(without).await.unwrap();
    assert!(!desk.till.open_drawer_for_sale(order).await.unwrap());
    assert_eq!(code(&desk.till.open_drawer().await.unwrap_err()), "no_drawer");
}

#[tokio::test]
async fn settings_are_checked_and_kept() {
    let desk = Desk::open().await;
    let save = |settings| desk.till.save_printer_settings(settings);
    for host in ["8.8.8.8", "printer.example.com", "", "192.168.1.5:80"] {
        let refused = save(settings(json!({ "type": "network", "host": host, "port": 9100 }))).await;
        assert_eq!(code(&refused.unwrap_err()), "printer_address_invalid", "{host}");
    }
    let port = settings(json!({ "type": "network", "host": "192.168.1.5", "port": 0 }));
    assert_eq!(code(&save(port).await.unwrap_err()), "printer_address_invalid");
    let mut odd = settings(json!({ "type": "system", "name": "Till" }));
    odd.dots = pos_types::SafeCount::new(600).unwrap();
    let flag = settings(json!({ "type": "system", "name": "-o" }));
    let slow = settings(json!({ "type": "serial", "port": "/dev/ttyUSB0", "baud": 1200 }));
    for wrong in [odd, flag, slow] {
        assert_eq!(code(&save(wrong).await.unwrap_err()), "printer_settings_invalid");
    }
    for connection in [
        json!({ "type": "network", "host": " 192.168.1.5 ", "port": 9100 }),
        json!({ "type": "system", "name": "Till Printer" }),
        json!({ "type": "serial", "port": "/dev/rfcomm0", "baud": 115_200 }),
    ] {
        let saved = save(settings(connection)).await.unwrap();
        let kept = desk.till.with_store(|store| store.printer_settings()).await.unwrap();
        assert_eq!(kept, Some(saved));
    }
}

#[tokio::test]
async fn the_system_printer_gets_the_same_bytes_as_the_network_one() {
    let printer = FakePrinter::start(Mood::Silent);
    let desk = Desk::with(&printer).await;
    let order = desk.sell().await;
    desk.till.test_print(receipt(), None).await.unwrap();
    printer.after_cuts(1);
    let questions = [&[0x10, 4, 2][..], &[0x10, 4, 4]].concat();
    let from_network = printer.raw();
    assert!(from_network.starts_with(&questions));
    let system = settings(json!({ "type": "system", "name": "Till" }));
    desk.till.save_printer_settings(system).await.unwrap();
    desk.till.test_print(receipt(), None).await.unwrap();
    assert!(*desk.system.got.lock().unwrap() == from_network[questions.len()..]);
    *desk.system.broken.lock().unwrap() = true;
    assert_eq!(code(&desk.print(order).await.unwrap_err()), "printer_error");
    *desk.system.paused.lock().unwrap() = true;
    assert_eq!(code(&desk.print(order).await.unwrap_err()), "printer_unreachable");
}

/// A pseudo terminal stands in for a serial port (AC-6).
#[cfg(target_os = "linux")]
#[tokio::test]
async fn a_serial_printer_gets_the_same_bytes() {
    use serialport::{SerialPort, TTYPort};
    use std::io::Read;

    let printer = FakePrinter::start(Mood::Silent);
    let desk = Desk::with(&printer).await;
    desk.till.test_print(receipt(), None).await.unwrap();
    printer.after_cuts(1);
    let expected = printer.raw();

    let (mut ours, theirs) = TTYPort::pair().unwrap();
    let port = theirs.name().unwrap();
    ours.set_timeout(Duration::from_secs(5)).unwrap();
    let length = expected.len();
    let reader = std::thread::spawn(move || {
        let mut got = vec![0; length];
        ours.read_exact(&mut got).unwrap();
        // Given back, because closing it here would be pulling the plug while the till still waits for the last byte.
        (got, ours)
    });
    let mut serial = settings(json!({ "type": "serial", "port": port, "baud": 115_200 }));
    desk.till.save_printer_settings(serial.clone()).await.unwrap();
    assert_eq!(desk.till.test_print(receipt(), None).await.unwrap(), PrintOutcome::Sent);
    let (got, _ours) = reader.join().unwrap();
    assert!(got == expected);
    drop(theirs);
    if let pos_types::tauri::PrinterConnection::Serial { port, .. } = &mut serial.connection {
        *port = "/dev/no-such-port".to_owned();
    }
    desk.till.save_printer_settings(serial).await.unwrap();
    let missing = desk.till.test_print(receipt(), None).await;
    assert_eq!(code(&missing.unwrap_err()), "printer_unreachable");
}

#[tokio::test]
async fn the_queue_has_an_end() {
    let printer = FakePrinter::start(Mood::Hangs);
    let desk = Desk::with(&printer).await;
    let mut jobs = tokio::task::JoinSet::new();
    for _ in 0..super::MAX_WAITING + 3 {
        let till = Arc::clone(&desk.till);
        jobs.spawn(async move { till.test_print(receipt(), None).await.map_err(|error| code(&error)) });
    }
    // The ones that found no room are told at once, long before the printer is through.
    assert_eq!(jobs.join_next().await.unwrap().unwrap(), Err("printer_busy".to_owned()));
}
