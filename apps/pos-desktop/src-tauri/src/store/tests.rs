//! The store's rules, one by one (spec 0008). What it does together with a real server is in `tests/`.

use std::collections::BTreeSet;

use pos_types::ids::{BranchId, OrderId, OrderItemId, UserId};
use pos_types::open::PulledOrderState;
use serde_json::{Value, json};

use super::testing::*;
use super::*;

fn code(result: Result<impl std::fmt::Debug, StoreError>) -> &'static str {
    match result.unwrap_err() {
        StoreError::Rule { code, .. } => code,
        other => panic!("not a rule: {other}"),
    }
}

fn count(store: &Store, sql: &str) -> i64 {
    store.conn.query_row(sql, [], |row| row.get(0)).unwrap()
}

fn edit(shop: &Shop, order: OrderId, base: i64, rows: Value) -> pos_types::tauri::CommitOrderArgs {
    let payload = json!({ "order": rows, "baseRevision": base, "userId": shop.user });
    args(order, &[json!({ "type": "order.edited", "payload": payload })])
}

fn days_ago(days: i64) -> String {
    format!("strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-{days} days')")
}

#[test]
fn a_sale_is_saved_with_its_events() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    let saved = shop.store.commit_order(&shop.sale(order)).unwrap();
    assert_eq!(
        (saved.till_code.as_str(), saved.order_seq.get(), saved.status.as_str()),
        ("T01", 1, "completed")
    );
    let stored = shop.store.get_order(order).unwrap();
    assert_eq!(stored.summary.paid_total.minor(), 538);
    assert!(stored.summary.unsent && stored.summary.completed_at.is_some());
    assert_eq!(
        (stored.rows.items.len(), stored.rows.taxes.len(), stored.payments.len()),
        (1, 1, 1)
    );
    let batch = shop.store.next_batch(&BTreeSet::new()).unwrap().unwrap();
    assert_eq!(
        batch.events.iter().map(|e| e.type_.as_str()).collect::<Vec<_>>(),
        ["order.saved", "payment.recorded", "order.moved"]
    );
    assert_eq!(batch.events[0].payload["orderSeq"], 1);
    assert_eq!(shop.store.unsent().unwrap().sales.get(), 1);
}

#[test]
fn events_are_numbered_without_a_gap_and_named_once() {
    let mut shop = Shop::new();
    for _ in 0..3 {
        shop.store.commit_order(&shop.sale(OrderId::new())).unwrap();
    }
    let events = shop.store.next_batch(&BTreeSet::new()).unwrap().unwrap().events;
    let numbers: Vec<_> = events.iter().map(|event| event.seq.get()).collect();
    assert_eq!(numbers, (1..=9).collect::<Vec<_>>());
    let names: BTreeSet<_> = events.iter().map(|event| event.id.to_string()).collect();
    assert_eq!(names.len(), 9);
    for name in names {
        assert_eq!(uuid::Uuid::parse_str(&name).unwrap().get_version_num(), 7);
    }
}

#[test]
fn only_a_payment_that_succeeded_counts_as_paid() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    let mut sale = shop.open_order(order);
    let paid = shop.sale(order).steps.remove(1);
    let mut failed = shop.sale(order).steps.remove(1);
    failed.payload["payment"]["status"] = "failed".into();
    sale.steps.extend([failed, paid]);
    shop.store.commit_order(&sale).unwrap();
    let stored = shop.store.get_order(order).unwrap();
    assert_eq!((stored.summary.paid_total.minor(), stored.payments.len()), (538, 2));
}

#[test]
fn a_bad_step_saves_nothing_and_uses_no_number() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    let mut sale = shop.sale(order);
    sale.steps[1].payload = json!({ "payment": { "amount": "lots" } });
    assert_eq!(code(shop.store.commit_order(&sale)), "invalid_event");
    assert_eq!(count(&shop.store, "SELECT count(*) FROM orders"), 0);
    assert_eq!(count(&shop.store, "SELECT count(*) FROM outbox"), 0);
    let next = OrderId::new();
    assert_eq!(shop.store.commit_order(&shop.sale(next)).unwrap().order_seq.get(), 1);
    let after = OrderId::new();
    assert_eq!(shop.store.commit_order(&shop.sale(after)).unwrap().order_seq.get(), 2);
}

#[test]
fn a_change_must_fit_the_order() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    let sale = shop.sale(order);
    shop.store.commit_order(&sale).unwrap();
    assert_eq!(code(shop.store.commit_order(&sale)), "invalid_event");
    let stale = json!({ "type": "order.moved", "phase": "voided",
        "payload": { "transition": shop.transition(order, Some("open"), "voided") } });
    assert_eq!(code(shop.store.commit_order(&args(order, &[stale]))), "stale_revision");
    let elsewhere = shop.open_order(OrderId::new());
    assert_eq!(
        code(shop.store.commit_order(&args(
            OrderId::new(),
            &[serde_json::to_value(&elsewhere.steps[0]).unwrap()]
        ))),
        "invalid_event"
    );
    let odd = json!({ "type": "order.painted", "payload": {} });
    assert_eq!(code(shop.store.commit_order(&args(order, &[odd]))), "invalid_event");
    assert_eq!(code(empty_store().commit_order(&sale)), "not_paired");
}

#[test]
fn an_order_too_big_to_send_is_refused() {
    let mut shop = Shop::new();
    let mut order = shop.open_order(OrderId::new());
    order.steps[0].payload["order"]["order"]["note"] = "x".repeat(4 * 1024 * 1024).into();
    assert_eq!(code(shop.store.commit_order(&order)), "order_too_large");
}

#[test]
fn an_edit_marks_what_it_leaves_out() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    shop.store.commit_order(&shop.open_order(order)).unwrap();
    let before = shop.store.get_order(order).unwrap();
    let mut rows = serde_json::to_value(&before.rows).unwrap();
    let tax = rows["taxes"][0].clone();
    rows["taxes"] = json!([]);
    rows["order"]["total"] = 500.into();
    assert_eq!(
        shop.store
            .commit_order(&edit(&shop, order, 1, rows.clone()))
            .unwrap()
            .revision
            .get(),
        2
    );
    let edited = shop.store.get_order(order).unwrap();
    assert_eq!((edited.rows.taxes.len(), edited.removed.taxes.len()), (0, 1));
    assert_eq!(edited.summary.total.minor(), 500);
    // It comes back with the ID it had.
    rows["taxes"] = json!([tax]);
    shop.store.commit_order(&edit(&shop, order, 2, rows.clone())).unwrap();
    let back = shop.store.get_order(order).unwrap();
    assert_eq!((back.rows.taxes.len(), back.removed.taxes.len()), (1, 0));

    assert_eq!(
        code(shop.store.commit_order(&edit(&shop, order, 1, rows.clone()))),
        "stale_revision"
    );
    let other_line = shop.rows(order, OrderItemId::new());
    assert_eq!(
        code(shop.store.commit_order(&edit(&shop, order, 3, other_line))),
        "invalid_event"
    );
    shop.store
        .conn
        .execute("UPDATE orders SET held_by_till_id = 'x'", [])
        .unwrap();
    assert_eq!(
        code(shop.store.commit_order(&edit(&shop, order, 3, rows))),
        "not_holder"
    );
}

#[test]
fn a_confirmed_order_is_fetched_again() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    shop.store.commit_order(&shop.sale(order)).unwrap();
    assert!(shop.store.pull_start().unwrap().refresh.is_empty());
    shop.send("retry");
    assert_eq!(shop.store.unsent().unwrap().sales.get(), 1);
    shop.send("a_word_from_the_future");
    assert_eq!(shop.store.unsent().unwrap().sales.get(), 1);
    shop.send("parked");
    assert_eq!(shop.store.unsent().unwrap().sales.get(), 0);
    assert_eq!(shop.store.pull_start().unwrap().refresh, [order]);
}

#[test]
fn a_stuck_event_holds_back_its_order_only() {
    let mut shop = Shop::new();
    let (first, second) = (OrderId::new(), OrderId::new());
    shop.store.commit_order(&shop.sale(first)).unwrap();
    shop.store.commit_order(&shop.sale(second)).unwrap();
    let batch = shop.store.next_batch(&BTreeSet::new()).unwrap().unwrap();
    shop.store.mark_stuck(&batch.events[0], "bad_request").unwrap();
    let next = shop.store.next_batch(&BTreeSet::new()).unwrap().unwrap();
    assert!(
        next.events
            .iter()
            .all(|event| event.entity_id.to_string() == second.to_string())
    );
    assert_eq!(shop.store.unsent().unwrap().stuck.get(), 1);
    // The same app version changes nothing; a new one tries again.
    shop.store.note_version("1").unwrap();
    shop.store.mark_stuck(&batch.events[0], "bad_request").unwrap();
    shop.store.note_version("1").unwrap();
    assert_eq!(shop.store.unsent().unwrap().stuck.get(), 1);
    shop.store.note_version("2").unwrap();
    assert_eq!(shop.store.unsent().unwrap().stuck.get(), 0);
}

#[test]
fn a_pull_never_overwrites_unsent_work() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    shop.store.commit_order(&shop.sale(order)).unwrap();
    let theirs = || shop.server_order(order, "open", 9);
    let row = theirs();
    shop.pull(changes(vec![row.clone()]));
    assert_eq!(shop.status(order), "completed", "it has unsent events");
    shop.send_all();
    shop.pull(changes(vec![row.clone()]));
    assert_eq!(shop.status(order), "completed", "it still waits for the whole order");
    let mut answer = changes(vec![row]);
    answer.orders.push((order, PulledOrderState::Sent));
    shop.pull(answer);
    assert_eq!(shop.status(order), "open");
    assert!(
        shop.store.get_order(order).unwrap().rows.items.is_empty(),
        "every local row is replaced"
    );
    assert!(!shop.store.awaits_refresh(order).unwrap());
}

#[test]
fn work_done_during_a_pull_survives_it() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    shop.store.commit_order(&shop.open_order(order)).unwrap();
    shop.send_all();
    let start = shop.store.pull_start().unwrap();
    let pay = args(
        order,
        &[json!({ "type": "order.moved", "phase": "completed",
        "payload": { "transition": shop.transition(order, Some("open"), "completed") } })],
    );
    shop.store.commit_order(&pay).unwrap();
    shop.send_all();
    // The server answered before it heard of the move.
    let mut answer = changes(vec![shop.server_order(order, "open", 1)]);
    answer.orders.push((order, PulledOrderState::Sent));
    shop.store.apply_pull(&start, &answer).unwrap();
    assert_eq!(shop.status(order), "completed");
    assert!(shop.store.awaits_refresh(order).unwrap());
}

#[test]
fn parked_keeps_waiting_and_missing_gives_up() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    shop.store.commit_order(&shop.sale(order)).unwrap();
    shop.send_all();
    for (state, waits) in [(PulledOrderState::Parked, true), (PulledOrderState::Missing, false)] {
        let mut answer = changes(vec![]);
        answer.orders.push((order, state));
        shop.pull(answer);
        assert_eq!(shop.store.awaits_refresh(order).unwrap(), waits);
        assert_eq!(shop.status(order), "completed");
    }
}

#[test]
fn a_full_pull_drops_what_the_server_no_longer_has() {
    let mut shop = Shop::new();
    let (ours, theirs) = (OrderId::new(), OrderId::new());
    shop.pull(changes(vec![shop.server_order(theirs, "open", 1)]));
    shop.store.commit_order(&shop.sale(ours)).unwrap();
    let applied = shop.pull(full(catalog(shop.branch, shop.user)));
    assert!(applied.orders && !applied.modules && !applied.resend);
    assert_eq!(code(shop.store.get_order(theirs)), "order_missing");
    assert_eq!(shop.status(ours), "completed");
    assert_eq!(shop.store.sellable_items().unwrap().items.len(), 2);
}

#[test]
fn a_restored_server_gets_everything_again() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    shop.store.commit_order(&shop.sale(order)).unwrap();
    shop.send_all();
    let mut restored = full(vec![shop.server_order(order, "open", 1)]);
    restored.epoch = "epoch-2".to_owned();
    assert!(shop.pull(restored).resend);
    assert_eq!(
        shop.status(order),
        "completed",
        "the server's older version does not win"
    );
    let batch = shop.store.next_batch(&BTreeSet::new()).unwrap().unwrap();
    assert_eq!(batch.events.len(), 3);
    assert_eq!(shop.store.sync_state().unwrap().epoch.as_deref(), Some("epoch-2"));
}

#[test]
fn a_pull_that_fails_changes_nothing() {
    let mut shop = Shop::new();
    let start = shop.store.pull_start().unwrap();
    let mut bad = full(catalog(shop.branch, shop.user));
    bad.rows[1].1.insert("isSystem".to_owned(), "yes".into());
    bad.cursor = "99".to_owned();
    assert!(shop.store.apply_pull(&start, &bad).is_err());
    assert_eq!(shop.store.pull_start().unwrap().cursor, start.cursor);
    assert_eq!(shop.store.list_staff().unwrap().staff.len(), 1);
}

#[test]
fn a_download_for_the_till_it_was_before_is_thrown_away() {
    let mut shop = Shop::new();
    let start = shop.store.pull_start().unwrap();
    shop.store
        .become_till(&paired_as("T02", shop.branch), "http://localhost/")
        .unwrap();
    assert_eq!(code(shop.store.apply_pull(&start, &changes(vec![]))), "pull_outdated");
}

#[test]
fn old_orders_and_events_are_pruned_together() {
    let mut shop = Shop::new();
    let (old, waiting) = (OrderId::new(), OrderId::new());
    for order in [old, waiting] {
        shop.store.commit_order(&shop.sale(order)).unwrap();
    }
    shop.send_all();
    shop.store
        .conn
        .execute_batch(&format!(
            "UPDATE orders SET completed_at = {0}; UPDATE outbox SET confirmed_at = {0};
             DELETE FROM refresh_orders WHERE order_id = '{old}';",
            days_ago(31)
        ))
        .unwrap();
    shop.pull(changes(vec![]));
    assert_eq!(code(shop.store.get_order(old)), "order_missing");
    assert_eq!(count(&shop.store, "SELECT count(*) FROM order_items"), 1);
    assert_eq!(
        count(&shop.store, "SELECT count(*) FROM outbox"),
        3,
        "the waiting order keeps its events"
    );
}

#[test]
fn staff_and_items_are_this_branchs() {
    let mut shop = Shop::new();
    let staff = shop.store.list_staff().unwrap();
    assert_eq!(staff.staff[0].permissions, ["orders.process"]);
    assert!(!serde_json::to_string(&staff).unwrap().contains("secret-hash"));
    let items = shop.store.sellable_items().unwrap().items;
    assert_eq!((items[0].unit_price.minor(), items[0].taxes.len()), (500, 1));
    let override_of = |i: usize, price: i64, available: bool| {
        row(
            "branch_variants",
            json!({ "branchId": shop.branch, "variantId": items[i].variant_id, "priceOverride": price,
                "available": available }),
        )
    };
    let rows = vec![override_of(0, 450, true), override_of(1, 1, false)];
    shop.pull(changes(rows));
    let items = shop.store.sellable_items().unwrap().items;
    assert_eq!(items.iter().map(|i| i.unit_price.minor()).collect::<Vec<_>>(), [450]);
    let gone = json!({ "userId": shop.user, "branchId": shop.branch, "removedAt": AT });
    shop.pull(changes(vec![row("user_branches", gone)]));
    assert!(shop.store.list_staff().unwrap().staff.is_empty());
}

#[test]
fn a_changed_role_changes_what_its_people_may_do() {
    let mut shop = Shop::new();
    let role: String = shop
        .store
        .conn
        .query_row("SELECT id FROM roles", [], |row| row.get(0))
        .unwrap();
    let changed = json!({ "id": role, "key": "manager", "name": "Manager",
        "permissions": ["orders.process", "orders.take_over"], "isSystem": true });
    shop.pull(changes(vec![row("roles", changed)]));
    let staff = shop.store.list_staff().unwrap().staff;
    assert_eq!(staff[0].role_key, "manager");
    assert_eq!(staff[0].permissions, ["orders.process", "orders.take_over"]);
}

#[test]
fn a_changed_module_or_brand_is_noticed() {
    let mut shop = Shop::new();
    let setting = json!({ "id": pos_types::ids::ModuleSettingId::new(), "module": "sample", "enabled": true,
        "settings": {} });
    let applied = shop.pull(changes(vec![row("module_settings", setting)]));
    assert!(applied.modules && !applied.branding);
    let mut business = catalog(shop.branch, UserId::new()).remove(0);
    business.1.insert("name".to_owned(), "Papa's".into());
    business.1.insert("logoKey".to_owned(), "logo-1".into());
    let applied = shop.pull(full(vec![business]));
    assert!(applied.branding);
    assert_eq!(shop.store.logo_wanted().unwrap().as_deref(), Some("logo-1"));
    let logo = sync_protocol::Logo {
        mime: "image/png".to_owned(),
        width: 64,
        height: 64,
        bytes: vec![1, 2, 3],
    };
    shop.store.cache_logo("logo-1", &logo).unwrap();
    assert_eq!(shop.store.logo_wanted().unwrap(), None);
    let branding = shop.store.branding_state().unwrap().branding.unwrap();
    assert_eq!(branding.logo.unwrap().data_base64, "AQID");
}

#[test]
fn pairing_again_keeps_the_old_tills_sales_apart() {
    let mut shop = Shop::new();
    let old = shop.till_id();
    let (sold, open) = (OrderId::new(), OrderId::new());
    shop.store.commit_order(&shop.sale(sold)).unwrap();
    shop.store.commit_order(&shop.open_order(open)).unwrap();
    shop.store.keep_identity("spt_old").unwrap();
    shop.store
        .become_till(&paired_as("T02", shop.branch), "http://localhost/")
        .unwrap();
    assert_eq!(shop.store.previous_tills().unwrap()[0].token, "spt_old");
    assert!(shop.store.holds(open, shop.till_id()).unwrap());
    let start = shop.store.pull_start().unwrap();
    assert_eq!((start.cursor, start.epoch.as_deref()), (None, Some(EPOCH)));
    let new = OrderId::new();
    assert_eq!(code(shop.store.commit_order(&shop.sale(new))), "not_logged_in");
    shop.store.act_as(shop.user);
    let saved = shop.store.commit_order(&shop.sale(new)).unwrap();
    assert_eq!((saved.till_code.as_str(), saved.order_seq.get()), ("T02", 1));
    let first = shop.store.next_batch(&BTreeSet::new()).unwrap().unwrap();
    assert_eq!(
        (first.till_id, first.events.len()),
        (old, 4),
        "one identity in a batch, the older first"
    );
    shop.send_all();
    let second = shop.store.next_batch(&BTreeSet::new()).unwrap().unwrap();
    assert_eq!(second.till_id, shop.till_id());
}

#[test]
fn another_branch_holds_none_of_the_old_orders() {
    let mut shop = Shop::new();
    let open = OrderId::new();
    shop.store.commit_order(&shop.open_order(open)).unwrap();
    let old = shop.till_id();
    shop.store
        .become_till(&paired_as("T09", BranchId::new()), "http://localhost/")
        .unwrap();
    assert!(shop.store.holds(open, old).unwrap());
    let every = serde_json::from_value(json!({})).unwrap();
    assert!(shop.store.list_orders(&every).unwrap().orders.is_empty());
}

#[test]
fn a_locked_till_keeps_only_what_it_still_has_to_send() {
    let mut shop = Shop::new();
    let (sent, unsent) = (OrderId::new(), OrderId::new());
    shop.store.commit_order(&shop.sale(sent)).unwrap();
    shop.send_all();
    shop.store.commit_order(&shop.sale(unsent)).unwrap();
    shop.store.lock().unwrap();
    for table in ["users", "business", "variants"] {
        assert_eq!(count(&shop.store, &format!("SELECT count(*) FROM {table}")), 0);
    }
    assert_eq!(count(&shop.store, "SELECT count(*) FROM orders"), 1);
    assert_eq!(count(&shop.store, "SELECT count(*) FROM outbox"), 3);
    assert_eq!(code(shop.store.commit_order(&shop.sale(OrderId::new()))), "till_locked");
    let start = shop.store.pull_start().unwrap();
    assert_eq!(code(shop.store.apply_pull(&start, &full(vec![]))), "pull_outdated");
}

#[test]
fn own_sales_are_the_completed_sales_of_this_till_alone() {
    let mut shop = Shop::new();
    let (first, second, open, elsewhere) = (OrderId::new(), OrderId::new(), OrderId::new(), OrderId::new());
    for order in [first, second] {
        shop.store.commit_order(&shop.sale(order)).unwrap();
    }
    shop.store.commit_order(&shop.open_order(open)).unwrap();
    let (table, mut other) = shop.server_order(elsewhere, "completed", 1);
    other.insert("tillId".into(), json!(pos_types::ids::TillId::new()));
    other.insert("completedAt".into(), json!("2026-12-24T10:00:00.000Z"));
    shop.pull(changes(vec![(table, other)]));
    shop.store
        .conn
        .execute(
            "UPDATE orders SET occurred_at = '2026-12-25T10:00:00.000Z' WHERE id = ?1",
            [first.to_string()],
        )
        .unwrap();
    let list = |args: Value| {
        let found = shop.store.list_orders(&serde_json::from_value(args).unwrap()).unwrap();
        found.orders.iter().map(|order| order.order_id).collect::<Vec<_>>()
    };
    assert_eq!(list(json!({})).len(), 4);
    assert_eq!(list(json!({ "ownSales": true })), [first, second], "newest first");
    assert_eq!(list(json!({ "ownSales": true, "limit": 1 })), [first]);
}

#[test]
fn what_was_printed_is_forgotten_with_its_order_or_after_30_days() {
    let mut shop = Shop::new();
    let (old, recent, gone) = (OrderId::new(), OrderId::new(), OrderId::new());
    for order in [old, recent] {
        shop.store.commit_order(&shop.sale(order)).unwrap();
    }
    shop.send_all();
    for order in [old, recent, gone] {
        shop.store.mark_printed(order).unwrap();
    }
    shop.store
        .conn
        .execute_batch(&format!(
            "UPDATE orders SET completed_at = {0} WHERE id = '{old}'; UPDATE outbox SET confirmed_at = {0};
             DELETE FROM refresh_orders; UPDATE order_prints SET first_printed_at = {0} WHERE order_id = '{gone}';",
            days_ago(31)
        ))
        .unwrap();
    // The server's copy of an order replaces its rows, never what was printed.
    let (table, mut again) = shop.server_order(recent, "completed", 2);
    again.insert("completedAt".into(), json!("2026-12-24T10:00:00.000Z"));
    shop.pull(changes(vec![(table, again)]));
    let left: Vec<String> = {
        let mut read = shop.store.conn.prepare("SELECT order_id FROM order_prints").unwrap();
        let rows = read.query_map([], |row| row.get(0)).unwrap();
        rows.collect::<Result<_, _>>().unwrap()
    };
    assert_eq!(left, [recent.to_string()]);

    shop.store.lock().unwrap();
    assert_eq!(count(&shop.store, "SELECT count(*) FROM order_prints"), 0);
}

fn at(time: &str) -> pos_types::Timestamp {
    pos_types::Timestamp::parse(&format!("2026-12-24T{time}.000Z")).unwrap()
}

/// The code and details a wrong PIN is answered with, whether it was checked or not.
fn wrong_pin(shop: &mut Shop, time: &str) -> (&'static str, Value) {
    let refusal = match shop.store.begin_pin_try(shop.user, at(time)) {
        Ok(attempt) => attempt.refusal,
        Err(error) => error,
    };
    match refusal {
        StoreError::Rule { code, details, .. } => (code, details.unwrap()),
        other => panic!("not a rule: {other}"),
    }
}

/// Everything about Ada but the hash and what `change` sets.
fn ada(shop: &Shop, change: &Value) -> (&'static str, JsonRow) {
    let role: String = shop
        .store
        .conn
        .query_row("SELECT id FROM roles", [], |row| row.get(0))
        .unwrap();
    let mut user = json!({ "id": shop.user, "roleId": role, "name": "Ada", "pinHash": "secret-hash" });
    for (property, value) in change.as_object().unwrap() {
        user[property] = value.clone();
    }
    row("users", user)
}

#[test]
fn wrong_pins_cost_longer_and_longer_waits() {
    let mut shop = Shop::new();
    for left in [4, 3, 2, 1] {
        assert_eq!(
            wrong_pin(&mut shop, "10:00:00"),
            ("pin_wrong", json!({ "triesLeft": left }))
        );
    }
    let until = |time: &str| ("pin_locked", json!({ "until": at(time) }));
    assert_eq!(wrong_pin(&mut shop, "10:00:00"), until("10:01:00"));
    // Trying during the wait neither counts nor makes it longer.
    assert_eq!(wrong_pin(&mut shop, "10:00:59"), until("10:01:00"));
    assert_eq!(wrong_pin(&mut shop, "10:01:00"), until("10:06:00"));
    assert_eq!(wrong_pin(&mut shop, "10:06:00"), until("10:21:00"));
    assert_eq!(wrong_pin(&mut shop, "10:21:00"), until("10:36:00"));
    // The clock was moved back two hours: the wait is cut to its own length, and stays there.
    assert_eq!(wrong_pin(&mut shop, "08:00:00"), until("08:15:00"));
    assert_eq!(wrong_pin(&mut shop, "08:10:00"), until("08:15:00"));
}

#[test]
fn a_right_pin_or_a_new_one_clears_the_count() {
    let mut shop = Shop::new();
    wrong_pin(&mut shop, "10:00:00");
    let person = shop.store.finish_pin_try(shop.user, "secret-hash").unwrap();
    assert_eq!(person.name, "Ada");
    assert_eq!(count(&shop.store, "SELECT count(*) FROM pin_attempts"), 0);
    for _ in 0..5 {
        wrong_pin(&mut shop, "10:00:00");
    }
    shop.pull(changes(vec![ada(&shop, &json!({ "pinHash": "new-hash" }))]));
    assert_eq!(
        wrong_pin(&mut shop, "10:00:01"),
        ("pin_wrong", json!({ "triesLeft": 4 }))
    );
}

#[test]
fn someone_removed_during_the_check_is_not_let_in() {
    for change in [json!({ "archivedAt": AT }), json!({ "pinHash": "new-hash" })] {
        let mut shop = Shop::new();
        shop.store.log_out();
        let attempt = shop.store.begin_pin_try(shop.user, at("10:00:00")).unwrap();
        shop.pull(changes(vec![ada(&shop, &change)]));
        let finished = shop.store.finish_pin_try(shop.user, &attempt.pin_hash);
        assert_eq!(code(finished), "staff_unavailable");
        assert!(shop.store.current_staff().unwrap().is_none());
    }
    let mut shop = Shop::new();
    assert!(matches!(
        shop.store.begin_pin_try(UserId::new(), at("10:00:00")),
        Err(StoreError::Rule {
            code: "staff_unavailable",
            ..
        })
    ));
}

#[test]
fn a_pull_logs_out_whoever_it_changes() {
    let mut shop = Shop::new();
    let applied = shop.pull(changes(vec![ada(&shop, &json!({ "name": "Ada O." }))]));
    assert!(applied.staff && !applied.catalog);
    assert_eq!(shop.store.current_staff().unwrap().unwrap().name, "Ada O.");
    let archived = |shop: &Shop| ada(shop, &json!({ "archivedAt": AT }));
    let new_pin = |shop: &Shop| ada(shop, &json!({ "pinHash": "new-hash" }));
    let moved = |shop: &Shop| {
        let gone = json!({ "userId": shop.user, "branchId": shop.branch, "removedAt": AT });
        row("user_branches", gone)
    };
    type Change<'a> = &'a dyn Fn(&Shop) -> (&'static str, JsonRow);
    let every: [Change<'_>; 3] = [&archived, &new_pin, &moved];
    for change in every {
        let mut shop = Shop::new();
        assert!(shop.pull(changes(vec![change(&shop)])).staff);
        assert!(shop.store.current_staff().unwrap().is_none());
        let sale = shop.sale(OrderId::new());
        assert_eq!(code(shop.store.commit_order(&sale)), "not_logged_in");
    }
}

#[test]
fn someone_without_a_pin_is_not_listed() {
    let mut shop = Shop::new();
    let mut no_pin = ada(&shop, &json!({}));
    no_pin.1.remove("pinHash");
    let applied = shop.pull(changes(vec![no_pin]));
    assert!(applied.staff);
    assert!(shop.store.list_staff().unwrap().staff.is_empty());
}

#[test]
fn only_the_person_logged_in_changes_an_order() {
    let mut shop = Shop::new();
    let order = OrderId::new();
    let sale = shop.sale(order);
    let other = json!(UserId::new());
    for (step, pointer) in [
        (0, "/transition/userId"),
        (0, "/order/order/userId"),
        (1, "/payment/userId"),
        (2, "/transition/userId"),
    ] {
        let mut wrong = sale.clone();
        *wrong.steps[step].payload.pointer_mut(pointer).unwrap() = other.clone();
        assert_eq!(
            code(shop.store.commit_order(&wrong)),
            "seller_mismatch",
            "{step} {pointer}"
        );
    }
    let mut nobody = sale.clone();
    nobody.steps[2].payload["transition"]
        .as_object_mut()
        .unwrap()
        .remove("userId");
    assert_eq!(code(shop.store.commit_order(&nobody)), "seller_mismatch");
    assert_eq!(count(&shop.store, "SELECT count(*) FROM orders"), 0);

    let open = shop.open_order(order);
    shop.store.commit_order(&open).unwrap();
    let rows = open.steps[0].payload["order"].clone();
    let mut change = edit(&shop, order, 1, rows);
    // Someone else goes on with an order Ada started: her name stays on it.
    let next = UserId::new();
    shop.store.act_as(next);
    assert_eq!(code(shop.store.commit_order(&change)), "seller_mismatch");
    change.steps[0].payload["userId"] = json!(next);
    shop.store.commit_order(&change).unwrap();

    assert_eq!(code(shop.store.check_seller(shop.user)), "seller_mismatch");
    shop.store.log_out();
    assert_eq!(code(shop.store.check_seller(next)), "not_logged_in");
    assert_eq!(code(shop.store.commit_order(&sale)), "not_logged_in");
}
