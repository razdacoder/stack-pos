//! The till core against a real API and Postgres (spec 0008, *Critical test scenarios*). Run with `pnpm test:till`,
//! which builds the API first. A plain `cargo test` leaves these out.
#![allow(clippy::unwrap_used)]

#[allow(dead_code, unused_imports)]
mod support;

use pos_desktop_lib::till::Signal;
use pos_types::ErrorBody;
use pos_types::ids::UserId;
use pos_types::open::{SyncBlock, TillState};
use pos_types::tauri::TakeOverOrderArgs;
use serde_json::json;
use support::{Machine, Network, Server, Trouble, pin_of};

const MAIN: &str = "MAIN";

async fn shop() -> (Server, Network) {
    let server = Server::start().await;
    let network = Network::to(&server.url).await;
    (server, network)
}

/// Every order whole, paid once and numbered once, and nothing flagged.
async fn assert_clean(server: &Server, sales: i64) {
    assert_eq!(
        server
            .count("SELECT count(*) FROM orders WHERE status = 'completed' AND invoice_no IS NOT NULL")
            .await,
        sales
    );
    assert_eq!(server.count("SELECT count(*) FROM orders").await, sales);
    assert_eq!(server.count("SELECT count(*) FROM payments").await, sales);
    assert_eq!(
        server
            .count("SELECT count(*) FROM orders WHERE paid_total <> total")
            .await,
        0
    );
    let flagged = server.sql("SELECT reason, details FROM sync_conflicts").await;
    assert!(flagged.is_empty(), "{flagged:?}");
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn an_offline_sale_reaches_the_server_after_a_crash() {
    let (server, network) = shop().await;
    let (mut machine, _) = Machine::paired(&server, &network, MAIN).await;
    network.set(Trouble::Cut).await;
    let order = machine.sell().await;
    let offline = machine.until("offline", |status| !status.online).await;
    assert_eq!((offline.state, offline.unsent_sales.get()), (TillState::Active, 1));
    machine.kill().await;
    machine.start();
    assert_eq!(machine.status().await.unsent_sales.get(), 1);
    network.set(Trouble::None).await;
    machine.until_settled().await;
    assert_clean(&server, 1).await;
    let protocol = server.count("SELECT protocol_version FROM tills").await;
    assert_eq!(u64::try_from(protocol).unwrap(), pos_types::PROTOCOL_VERSION);
    assert_eq!(machine.order(order).await.summary.status, "completed");
    assert!(machine.status().await.online);
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn pairing_again_after_a_lost_answer_works_and_a_bad_code_does_not() {
    let (server, network) = shop().await;
    let machine = Machine::new();
    let refused = machine.till().pair(&network.url, "2222-2222").await.unwrap_err();
    assert_eq!(refused.code.to_string(), "pairing_code_invalid");
    assert_eq!(machine.status().await.state, TillState::Unpaired);
    let far = machine
        .till()
        .pair("http://shop.example.com", "2222-2222")
        .await
        .unwrap_err();
    assert_eq!(far.code.to_string(), "address_needs_https");

    let (_, code) = server.add_till(MAIN).await;
    network.set(Trouble::LoseAnswers).await;
    let lost = machine.till().pair(&network.url, &code).await.unwrap_err();
    assert_eq!(lost.code.to_string(), "server_unreachable");
    network.set(Trouble::None).await;
    machine.till().pair(&network.url, &code.to_lowercase()).await.unwrap();
    machine.until("ready", |status| status.ready).await;
    let again = machine.till().pair(&network.url, &code).await.unwrap_err();
    assert_eq!(again.code.to_string(), "already_paired");

    // An answer lost for one code must not spoil the next code.
    let (other, (_, first), (_, second)) = (Machine::new(), server.add_till(MAIN).await, server.add_till(MAIN).await);
    network.set(Trouble::LoseAnswers).await;
    other.till().pair(&network.url, &first).await.unwrap_err();
    network.set(Trouble::None).await;
    other.till().pair(&network.url, &second).await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn a_till_sells_through_an_update_and_a_login_page() {
    let (server, network) = shop().await;
    let (machine, _) = Machine::paired(&server, &network, MAIN).await;
    network
        .set(Trouble::Answer(
            "HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\nLog in",
        ))
        .await;
    let portal = machine.until("offline", |status| !status.online).await;
    assert_eq!((portal.state, portal.block), (TillState::Active, None));
    let too_old = "HTTP/1.1 426 Upgrade Required\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n{\"error\":{\"code\":\"upgrade_required\",\"message\":\"This is too old\"}}";
    network.set(Trouble::Answer(too_old)).await;
    let blocked = machine.until("blocked", |status| status.block.is_some()).await;
    assert_eq!(
        (blocked.state, blocked.block),
        (TillState::Active, Some(SyncBlock::UpgradeRequired))
    );
    machine.sell().await;
    network.set(Trouble::None).await;
    machine.until_settled().await;
    machine.until("unblocked", |status| status.block.is_none()).await;
    assert_clean(&server, 1).await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn a_revoked_till_sends_its_last_sales_and_wipes_itself() {
    let (server, network) = shop().await;
    let (machine, id) = Machine::paired(&server, &network, MAIN).await;
    network.set(Trouble::Cut).await;
    machine.sell().await;
    server.dashboard(&format!("tills/{id}/revoke"), json!({})).await;
    network.set(Trouble::None).await;
    let locked = machine
        .until("locked", |status| status.state == TillState::Locked)
        .await;
    assert_eq!(locked.unsent_sales.get(), 1);
    let staff = machine.till().with_store(|store| store.list_staff()).await.unwrap();
    assert!(staff.staff.is_empty());
    assert_eq!(server.count("SELECT count(*) FROM orders").await, 0);
    // An owner decides on the final upload by this number.
    let unsent = format!("SELECT unsent_count FROM tills WHERE id = '{id}'");
    assert_eq!(server.count(&unsent).await, 1);

    server.dashboard(&format!("tills/{id}/recovery"), json!({})).await;
    machine
        .until("wiped", |status| status.state == TillState::Unpaired)
        .await;
    assert_clean(&server, 1).await;
    assert!(machine.holds_no_data());
    let mut left = server.count(&unsent).await;
    for _ in 0..50 {
        if left == 0 {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        left = server.count(&unsent).await;
    }
    assert_eq!(left, 0, "the dashboard still waits for sales that arrived");
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn a_machine_paired_again_sends_the_old_tills_sales_under_its_name() {
    let (server, network) = shop().await;
    let (machine, id) = Machine::paired(&server, &network, MAIN).await;
    network.set(Trouble::Cut).await;
    machine.sell().await;
    let open = machine.open().await;
    server.dashboard(&format!("tills/{id}/revoke"), json!({})).await;
    network.set(Trouble::None).await;
    machine
        .until("locked", |status| status.state == TillState::Locked)
        .await;

    let (_, code) = server.add_till(MAIN).await;
    machine.till().pair(&network.url, &code).await.unwrap();
    machine.until("ready", |status| status.ready).await;
    machine.until_settled().await;
    let sold = server
        .sql("SELECT t.code, o.order_seq::int AS seq FROM orders o JOIN tills t ON t.id = o.till_id ORDER BY 2")
        .await;
    assert_eq!(
        sold,
        [json!({ "code": "T01", "seq": 1 }), json!({ "code": "T01", "seq": 2 })]
    );
    // The machine still holds what it had open, under its new name.
    machine.edit(open, "still mine").await.unwrap();
    machine.settle(open).await;
    machine.until_settled().await;
    assert_clean(&server, 2).await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn sales_come_back_after_the_server_is_restored() {
    let (server, network) = shop().await;
    let (first, _) = Machine::paired(&server, &network, MAIN).await;
    let (second, _) = Machine::paired(&server, &network, MAIN).await;
    server.backup().await;
    first.sell().await;
    let shared = first.open().await;
    first.until_settled().await;
    second
        .until_store("the shared order", move |store| store.get_order(shared).ok())
        .await;
    second.settle(shared).await;
    second.sell().await;
    second.until_settled().await;
    network.set(Trouble::Cut).await;
    let edited = first.open().await;
    first.edit(edited, "not sent yet").await.unwrap();
    server.restore().await;
    assert_eq!(server.count("SELECT count(*) FROM orders").await, 0);
    network.set(Trouble::None).await;
    // The one that paid for an order the server no longer knows goes first, so its payment has to wait there.
    second.until_settled().await;
    first.until("sent", |status| status.unsent_sales.get() == 0).await;
    first.until_settled().await;
    let note = server
        .sql(&format!("SELECT note, revision FROM orders WHERE id = '{edited}'"))
        .await;
    assert_eq!(note, [json!({ "note": "not sent yet", "revision": 2 })]);
    first
        .until_store("the paid order", move |store| {
            store
                .get_order(shared)
                .ok()
                .filter(|order| order.summary.status == "completed")
        })
        .await;
    first.settle(edited).await;
    first.until_settled().await;
    assert_eq!(
        server
            .count("SELECT count(*) FROM orders WHERE status = 'completed' AND paid_total = total")
            .await,
        4
    );
    assert_eq!(server.count("SELECT count(*) FROM payments").await, 4);
    assert_eq!(
        server
            .count("SELECT count(*) FROM sync_parked_events WHERE resolved_at IS NULL")
            .await,
        0
    );
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn a_till_the_restored_server_forgot_pairs_again_and_loses_nothing() {
    let (server, network) = shop().await;
    server.backup().await;
    let (machine, _) = Machine::paired(&server, &network, MAIN).await;
    machine.sell().await;
    machine.until_settled().await;
    network.set(Trouble::Cut).await;
    machine.sell().await;
    server.restore().await;
    network.set(Trouble::None).await;
    let forgotten = machine.until("unknown", |status| status.block.is_some()).await;
    assert_eq!(
        (forgotten.state, forgotten.block),
        (TillState::Active, Some(SyncBlock::TillUnknown))
    );
    let (_, code) = server.add_till(MAIN).await;
    machine.till().pair(&network.url, &code).await.unwrap();
    machine.until("ready", |status| status.ready).await;
    machine.until_settled().await;
    assert_clean(&server, 2).await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn a_till_restored_to_before_it_was_paired_pairs_again_and_loses_nothing() {
    let (server, network) = shop().await;
    let (_, first_code) = server.add_till(MAIN).await;
    server.backup().await;
    let machine = Machine::new();
    machine.till().pair(&network.url, &first_code).await.unwrap();
    machine.until("ready", |status| status.ready).await;
    machine.sell().await;
    machine.until_settled().await;
    network.set(Trouble::Cut).await;
    machine.sell().await;
    server.restore().await;
    network.set(Trouble::None).await;
    machine.until("unknown", |status| status.block.is_some()).await;
    let (_, code) = server.add_till(MAIN).await;
    machine.till().pair(&network.url, &code).await.unwrap();
    machine.until("ready", |status| status.ready).await;
    machine.sell().await;
    machine.until_settled().await;
    assert_clean(&server, 3).await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn old_sales_the_server_refuses_do_not_hold_up_new_ones() {
    let (server, network) = shop().await;
    let (machine, id) = Machine::paired(&server, &network, MAIN).await;
    network.set(Trouble::Cut).await;
    machine.sell().await;
    // As if another machine had paired as this till since.
    server
        .sql(&format!(
            "UPDATE tills SET token_hash = repeat('0', 64) WHERE id = '{id}' RETURNING code"
        ))
        .await;
    network.set(Trouble::None).await;
    machine.until("unknown", |status| status.block.is_some()).await;
    let (_, code) = server.add_till(MAIN).await;
    machine.till().pair(&network.url, &code).await.unwrap();
    machine.until("ready", |status| status.ready).await;
    machine.sell().await;
    let status = machine
        .until("sent but for the old sale", |status| status.unsent_sales.get() == 1)
        .await;
    assert_eq!(status.block, None);
    let sold = server
        .sql("SELECT t.code FROM orders o JOIN tills t ON t.id = o.till_id")
        .await;
    assert_eq!(sold, [json!({ "code": "T02" })]);
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn taking_an_order_over_leaves_the_old_holder_with_the_servers_version() {
    let (server, network) = shop().await;
    let cut_off = Network::to(&server.url).await;
    let (holder, _) = Machine::paired(&server, &cut_off, MAIN).await;
    let (other, _) = Machine::paired(&server, &network, MAIN).await;
    let order = holder.open().await;
    holder.until_settled().await;
    other
        .until_store("the order", move |store| store.get_order(order).ok())
        .await;
    assert_eq!(
        other.edit(order, "no").await.unwrap_err().code.to_string(),
        "not_holder"
    );

    cut_off.set(Trouble::Cut).await;
    holder.edit(order, "from the old holder").await.unwrap();
    server
        .sql("UPDATE tills SET last_seen_at = now() - interval '1 hour' WHERE code = 'T01'")
        .await;
    let staff = other.till().with_store(|store| store.list_staff()).await.unwrap().staff;
    let person = |role: &str| staff.iter().find(|p| p.role_key == role).unwrap().user_id;
    let mut ask = TakeOverOrderArgs {
        order_id: order,
        user_id: person("cashier"),
        approved_by_user_id: None,
    };
    other.till().log_out().await.unwrap();
    let nobody = other.till().take_over(&ask).await.unwrap_err();
    assert_eq!(nobody.code.to_string(), "not_logged_in");
    assert_eq!(other.seller().await.user_id, ask.user_id);
    let refused = other.till().take_over(&ask).await.unwrap_err();
    assert_eq!(refused.code.to_string(), "approval_required");
    assert_eq!(refused.details.unwrap()["holder"]["code"], "T01");
    ask.approved_by_user_id = Some(person("manager"));
    other.till().take_over(&ask).await.unwrap();
    other.edit(order, "from the new holder").await.unwrap();
    other.until_settled().await;

    cut_off.set(Trouble::None).await;
    holder.until_settled().await;
    let stored = holder.order(order).await;
    assert_eq!(stored.rows.order.note.as_deref(), Some("from the new holder"));
    assert_eq!(
        holder.edit(order, "again").await.unwrap_err().code.to_string(),
        "not_holder"
    );
    let refused = server
        .count("SELECT count(*) FROM sync_conflicts WHERE reason = 'order_edit_refused'")
        .await;
    assert_eq!(refused, 1);
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn changes_in_the_dashboard_arrive_without_a_restart() {
    let (server, network) = shop().await;
    let (machine, _) = Machine::paired(&server, &network, MAIN).await;
    machine.signals();
    server
        .sql("UPDATE business SET name = 'New Name'; INSERT INTO module_settings (module, enabled, settings) VALUES ('laundry', true, '{}')")
        .await;
    machine
        .until_store("the new name", |store| {
            store
                .branding_state()
                .ok()?
                .branding
                .filter(|branding| branding.name == "New Name")
        })
        .await;
    machine
        .until_store("the module", |store| store.module_state().ok()?.rows.pop())
        .await;
    let signals = machine.signals();
    assert!(
        signals.contains(&Signal::Branding) && signals.contains(&Signal::Modules),
        "{signals:?}"
    );
    assert_eq!(
        machine
            .till()
            .set_server_address("http://127.0.0.1:1")
            .await
            .unwrap_err()
            .code
            .to_string(),
        "server_unreachable"
    );
    machine.till().set_server_address(&server.url).await.unwrap();
    machine.sell().await;
    machine.until_settled().await;
    assert_clean(&server, 1).await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn random_failures_lose_and_repeat_nothing() {
    const SALES: i64 = 40;
    let seed = std::env::var("STACKPOS_SEED").ok().and_then(|seed| seed.parse().ok());
    let seed: u64 = seed.unwrap_or_else(|| u64::from(std::process::id()) * 7919 + 1);
    println!("seed: STACKPOS_SEED={seed}");
    let (server, network) = shop().await;
    let (first, _) = Machine::paired(&server, &network, MAIN).await;
    let (second, _) = Machine::paired(&server, &network, MAIN).await;
    network.set(Trouble::Random(seed)).await;
    for _ in 0..SALES / 4 {
        for machine in [&first, &second] {
            machine.sell().await;
            let order = machine.open().await;
            machine.till().sync_now().await.unwrap();
            tokio::time::sleep(std::time::Duration::from_millis(40)).await;
            machine.settle(order).await;
        }
    }
    first.until_settled().await;
    second.until_settled().await;
    network.set(Trouble::None).await;
    assert_clean(&server, SALES).await;
    for machine in [&first, &second] {
        let every = serde_json::from_value(json!({ "limit": 500 })).unwrap();
        let orders = machine
            .until_store("every sale", move |store| {
                store
                    .list_orders(&every)
                    .ok()
                    .filter(|list| list.orders.len() == usize::try_from(SALES).unwrap())
            })
            .await;
        for order in orders.orders {
            assert_eq!((order.status.as_str(), order.paid_total), ("completed", order.total));
        }
    }
}

/// Tries a PIN nobody has.
async fn wrong(machine: &Machine, user: UserId) -> ErrorBody {
    let refused = machine.till().log_in(user, "000000".to_owned()).await;
    refused.unwrap_err().to_body()
}

/// Spec 0009, AC-14, AC-15 and AC-17: the PIN the server hashed works offline, wrong ones count over a restart, and a
/// changed PIN locks the till.
#[tokio::test(flavor = "multi_thread")]
#[ignore = "needs a real API: pnpm test:till"]
async fn a_pin_logs_in_offline_and_a_new_one_locks_the_till() {
    let (server, network) = shop().await;
    let (mut machine, _) = Machine::paired(&server, &network, MAIN).await;
    let staff = machine
        .till()
        .with_store(|store| store.list_staff())
        .await
        .unwrap()
        .staff;
    let names: Vec<&str> = staff.iter().map(|person| person.name.as_str()).collect();
    assert_eq!(
        names,
        ["Ada (owner)", "Bola (cashier)", "Musa (manager)"],
        "this branch and the owner"
    );
    let bola = &staff[1];

    network.set(Trouble::Cut).await;
    machine.until("offline", |status| !status.online).await;
    for left in [4, 3] {
        let refused = wrong(&machine, bola.user_id).await;
        assert_eq!(refused.code.to_string(), "pin_wrong");
        assert_eq!(refused.details.unwrap(), json!({ "triesLeft": left }));
    }
    machine.kill().await;
    machine.start();
    assert_eq!(
        wrong(&machine, bola.user_id).await.details.unwrap(),
        json!({ "triesLeft": 2 })
    );
    let person = machine
        .till()
        .log_in(bola.user_id, pin_of(&bola.name).to_owned())
        .await
        .unwrap();
    assert_eq!(person.name, bola.name);
    machine.sell().await;

    network.set(Trouble::None).await;
    machine.until_settled().await;
    machine.signals();
    let path = format!("staff/{}/pin", bola.user_id);
    server.dashboard_put(&path, json!({ "pin": "739164" })).await;
    machine
        .until_store("a locked till", |store| {
            store.current_staff().unwrap().is_none().then_some(())
        })
        .await;
    assert!(machine.signals().contains(&Signal::Staff));
    let old = machine.till().log_in(bola.user_id, pin_of(&bola.name).to_owned()).await;
    assert_eq!(old.unwrap_err().to_body().code.to_string(), "pin_wrong");
    machine.till().log_in(bola.user_id, "739164".to_owned()).await.unwrap();
    machine.till().log_out().await.unwrap();
    assert!(
        machine
            .till()
            .with_store(|store| store.current_staff())
            .await
            .unwrap()
            .is_none()
    );
}
