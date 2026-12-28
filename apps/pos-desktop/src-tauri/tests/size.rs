//! A big shop on a slow line (spec 0008, AC-27). Run with `pnpm test:till-size`, which builds the API first and this
//! in release mode, as a till runs it.
#![allow(clippy::unwrap_used)]

#[allow(dead_code, unused_imports)]
mod support;

use std::time::{Duration, Instant};

use support::{Machine, Network, Server, Trouble};

const PRODUCTS: i64 = 10_000;
const CUSTOMERS: i64 = 50_000;
/// 30 days of 500 sales, with 3 lines each.
const SALES: i64 = 30 * 500;
const LINES: i64 = 3;

/// 20 Mbit/s.
const LINK_BYTES_PER_SECOND: usize = 20 * 1_000_000 / 8;
const FIRST_PULL_WITHIN: Duration = Duration::from_secs(60);
const SAVE_WITHIN: Duration = Duration::from_millis(100);
const SAVES: usize = 400;

/// Fills the seeded shop up to the size above. `till` made the old sales.
async fn grow(server: &Server, till: &str) {
    let grow = format!(
        "
        CREATE TEMP TABLE new_products AS
            SELECT uuidv7() AS product_id, uuidv7() AS variant_id, n FROM generate_series(1, {PRODUCTS} - 5) n;
        INSERT INTO products (id, category_id, name, description)
            SELECT product_id, (SELECT id FROM categories ORDER BY name LIMIT 1), 'Product number ' || n,
                'An ordinary thing a shop sells' FROM new_products;
        INSERT INTO variants (id, product_id, sku, barcode, price, is_default)
            SELECT variant_id, product_id, 'SKU-' || n, lpad(n::text, 13, '0'), 10000 + n, true FROM new_products;
        INSERT INTO product_tax_rates (product_id, tax_rate_id)
            SELECT product_id, (SELECT id FROM tax_rates LIMIT 1) FROM new_products;
        INSERT INTO customers (name, phone_e164, email)
            SELECT 'Customer number ' || n, '+23480' || lpad(n::text, 8, '0'), 'customer' || n || '@example.com'
            FROM generate_series(1, {CUSTOMERS}) n;
        CREATE TEMP TABLE new_orders AS
            SELECT uuidv7() AS id, n, now() - (n * interval '30 days' / ({SALES} + 1)) AS at
            FROM generate_series(1, {SALES}) n;
        INSERT INTO orders (id, kind, module, status, branch_id, till_id, held_by_till_id, user_id, order_seq,
                invoice_series, invoice_no, business_date, subtotal, discount_total, tax_total, total, paid_total,
                occurred_at, completed_at)
            SELECT o.id, 'sale', 'retail', 'completed', t.branch_id, t.id, t.id, (SELECT id FROM users LIMIT 1), o.n,
                'OLD', o.n, o.at::date, 30000, 0, 2250, 32250, 32250, o.at, o.at
            FROM new_orders o, tills t WHERE t.id = '{till}';
        CREATE TEMP TABLE new_items AS
            SELECT uuidv7() AS id, o.id AS order_id, line, p.* FROM new_orders o
            CROSS JOIN generate_series(1, {LINES}) line
            JOIN new_products p ON p.n = 1 + (o.n * line) % ({PRODUCTS} - 5);
        INSERT INTO order_items (id, order_id, line_no, variant_id, product_id, product_name, sku, unit, unit_price,
                quantity_milli, line_subtotal, line_discount, line_tax, line_total)
            SELECT id, order_id, line, variant_id, product_id, 'Product number ' || n, 'SKU-' || n, 'each', 10000,
                1000, 10000, 0, 750, 10750 FROM new_items;
        INSERT INTO order_item_taxes (order_item_id, tax_rate_id, name, rate_bp, inclusive, amount)
            SELECT i.id, r.id, r.name, r.rate_bp, r.inclusive, 750 FROM new_items i, (SELECT * FROM tax_rates LIMIT 1) r;
        INSERT INTO payments (order_id, method, amount, status, till_id, occurred_at)
            SELECT id, 'cash', 32250, 'succeeded', '{till}', at FROM new_orders;
        "
    );
    server.sql(&grow).await;
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "takes a minute, and only a release build says anything: pnpm test:till-size"]
async fn a_big_shop_downloads_in_a_minute_and_saves_at_once() {
    let server = Server::start().await;
    let (old, _) = server.add_till("MAIN").await;
    grow(&server, &old).await;
    assert_eq!(server.count("SELECT count(*) FROM products").await, PRODUCTS);
    assert_eq!(server.count("SELECT count(*) FROM order_items").await, SALES * LINES);

    let network = Network::to(&server.url).await;
    let (_, code) = server.add_till("MAIN").await;
    let machine = Machine::new();
    network.set(Trouble::Slow(LINK_BYTES_PER_SECOND)).await;
    let started = Instant::now();
    machine.till().pair(&network.url, &code).await.unwrap();
    while !machine.status().await.ready {
        assert!(
            started.elapsed() < 3 * FIRST_PULL_WITHIN,
            "{:?}",
            machine.status().await
        );
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let pulled = started.elapsed();
    println!("first pull: {:.1} s", pulled.as_secs_f64());

    // The loop keeps sending and pulling meanwhile, as it does in a shop.
    let mut saves = Vec::with_capacity(SAVES);
    let sales = machine.sales(SAVES).await;
    for sale in sales {
        let started = Instant::now();
        machine.till().commit(sale).await.unwrap();
        saves.push(started.elapsed());
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    saves.sort_unstable();
    let p95 = saves[SAVES * 95 / 100];
    println!(
        "save: median {:?}, p95 {p95:?}, worst {:?}",
        saves[SAVES / 2],
        saves[SAVES - 1]
    );

    assert!(pulled < FIRST_PULL_WITHIN, "the first pull took {pulled:?}");
    assert!(p95 < SAVE_WITHIN, "a save took {p95:?} at the 95th percentile");
}
