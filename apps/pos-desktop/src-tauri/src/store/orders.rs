//! Orders: `commit_order`, the only way to change one, and reading them back.
//!
//! Rust checks shapes, numbers and who holds the order. Prices, totals and which moves are allowed come worked out
//! from packages/core in the webview.

use pos_types::ids::{OrderId, TillId, UserId};
use pos_types::sync::{OrderEditedPayload, OrderMovedPayload, OrderRows, OrderSavedPayload, PaymentRecordedPayload};
use pos_types::tauri::{
    CommitOrderArgs, CommitOrderResult, ListOrdersArgs, ListOrdersResult, OrderStep, RemovedOrderRows, TillOrder,
    TillOrderSummary,
};
use pos_types::{ErrorBody, OrderStepPhase, OrderTransition, Timestamp, open::TillEventType};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

use super::identity::Identity;
use super::outbox;
use super::pin_attempts::seller_mismatch;
use super::tables::{JsonRow, json_row, read_rows, typed, write_row};
use super::{Store, StoreError, error_body};

/// The biggest event a till stores: the server's body limit is twice this.
const MAX_EVENT_BYTES: usize = 4 * 1024 * 1024;
const DEFAULT_LIST: i64 = 100;
const MAX_LIST: i64 = 500;

/// What a stored order looks like to the rules here.
struct Head {
    status: String,
    branch_id: String,
    held_by: Option<String>,
    revision: i64,
    closed: bool,
}

impl StoreError {
    /// The error `commit_order` rejects with: anything the disk did is `store_write_failed`.
    pub fn to_commit_body(&self) -> ErrorBody {
        match self {
            StoreError::Rule { .. } => self.to_body(),
            _ => error_body("store_write_failed", "The sale was not saved. Try again"),
        }
    }
}

fn invalid(message: impl Into<String>) -> StoreError {
    StoreError::rule("invalid_event", message)
}

impl Store {
    /// Changes one order: every step and its event are saved together, or nothing is (spec 0008, AC-6).
    pub fn commit_order(&mut self, args: &CommitOrderArgs) -> Result<CommitOrderResult, StoreError> {
        let till = self.paired()?;
        if till.revoked {
            return Err(StoreError::rule("till_locked", "This till was switched off"));
        }
        let seller = self.seller()?;
        let order_id = args.order_id.to_string();
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        for step in &args.steps {
            let payload = apply_step(&tx, &till, seller, args.order_id, step)?;
            if payload.len() > MAX_EVENT_BYTES {
                return Err(StoreError::rule("order_too_large", "This order is too big to save"));
            }
            let kind = step.type_.as_str().to_owned();
            outbox::record(
                &tx,
                &till.till_id.to_string(),
                outbox::ORDER,
                &order_id,
                &kind,
                &payload,
            )?;
        }
        let (till_code, order_seq, revision, status) = tx
            .prepare_cached("SELECT till_code, order_seq, revision, status FROM orders WHERE id = ?1")?
            .query_row([&order_id], |row| {
                Ok((row.get(0)?, row.get::<_, i64>(1)?, row.get::<_, i64>(2)?, row.get(3)?))
            })?;
        tx.commit()?;
        self.touch(&order_id);
        Ok(CommitOrderResult {
            order_id: args.order_id,
            till_code,
            order_seq: positive(order_seq)?,
            revision: positive(revision)?,
            status,
        })
    }

    /// Orders of this branch, newest first. With `own_sales`, only the sales this till completed itself.
    pub fn list_orders(&self, args: &ListOrdersArgs) -> Result<ListOrdersResult, StoreError> {
        let till = self.paired()?;
        let open = if args.open_only == Some(true) {
            "AND t.completed_at IS NULL AND t.voided_at IS NULL"
        } else {
            ""
        };
        let own = if args.own_sales == Some(true) {
            "AND t.till_id = ?3 AND t.kind = 'sale' AND t.completed_at IS NOT NULL AND t.voided_at IS NULL"
        } else {
            "AND ?3 IS NOT NULL"
        };
        let limit = args.limit.map_or(DEFAULT_LIST, |n| n.get().min(MAX_LIST));
        let rows = read_rows(
            &self.conn,
            "orders",
            &format!("WHERE t.branch_id = ?1 {open} {own} ORDER BY t.occurred_at DESC, t.id DESC LIMIT ?2"),
            params![till.branch_id.to_string(), limit, till.till_id.to_string()],
        )?;
        let orders = rows
            .into_iter()
            .map(|row| self.summary(row))
            .collect::<Result<_, _>>()?;
        Ok(ListOrdersResult { orders })
    }

    /// One whole order.
    pub fn get_order(&self, order: OrderId) -> Result<TillOrder, StoreError> {
        let id = order.to_string();
        let row = read_rows(&self.conn, "orders", "WHERE t.id = ?1", [&id])?
            .pop()
            .ok_or_else(|| StoreError::rule("order_missing", "This till does not have that order"))?;
        let of_order = "WHERE t.order_id = ?1";
        let of_items = "JOIN order_items i ON i.id = t.order_item_id WHERE i.order_id = ?1";
        let sorted = |table: &str, rest: &str, order_by: &str| {
            read_rows(&self.conn, table, &format!("{rest} ORDER BY {order_by}"), [&id])
        };
        let (modifiers, gone_modifiers) = split_removed(sorted("order_item_modifiers", of_items, "i.line_no, t.id")?);
        let (taxes, gone_taxes) = split_removed(sorted("order_item_taxes", of_items, "i.line_no, t.id")?);
        let (discounts, gone_discounts) = split_removed(sorted("order_discounts", of_order, "t.position, t.id")?);
        Ok(TillOrder {
            rows: OrderRows {
                order: one(row.clone())?,
                items: typed(sorted("order_items", of_order, "t.line_no")?)?,
                modifiers: typed(modifiers)?,
                taxes: typed(taxes)?,
                discounts: typed(discounts)?,
            },
            removed: RemovedOrderRows {
                modifiers: typed(gone_modifiers)?,
                taxes: typed(gone_taxes)?,
                discounts: typed(gone_discounts)?,
            },
            payments: typed(sorted("payments", of_order, "t.occurred_at, t.id")?)?,
            summary: self.summary(row)?,
        })
    }

    fn summary(&self, mut row: JsonRow) -> Result<TillOrderSummary, StoreError> {
        let id = row.remove("id").unwrap_or_default();
        let unsent = outbox::has_unconfirmed(&self.conn, id.as_str().unwrap_or_default())?;
        row.insert("orderId".to_owned(), id);
        row.insert("unsent".to_owned(), Value::Bool(unsent));
        one(row)
    }

    /// Whether this till may edit the order's lines.
    pub fn holds(&self, order: OrderId, till: TillId) -> Result<bool, StoreError> {
        Ok(head(&self.conn, &order.to_string())?.is_some_and(|h| h.held_by == Some(till.to_string())))
    }
}

fn one<T: DeserializeOwned>(row: JsonRow) -> Result<T, StoreError> {
    Ok(serde_json::from_value(Value::Object(row))?)
}

fn positive(n: i64) -> Result<std::num::NonZeroU64, StoreError> {
    u64::try_from(n)
        .ok()
        .and_then(std::num::NonZeroU64::new)
        .ok_or_else(|| StoreError::corrupt("a number that must be above zero".to_owned()))
}

/// The rows that count, and the ones an edit removed.
fn split_removed(rows: Vec<JsonRow>) -> (Vec<JsonRow>, Vec<JsonRow>) {
    rows.into_iter().partition(|row| !row.contains_key("removedAt"))
}

fn head(conn: &Connection, order_id: &str) -> Result<Option<Head>, StoreError> {
    Ok(conn
        .prepare_cached(
            "SELECT status, branch_id, held_by_till_id, revision, completed_at IS NOT NULL OR voided_at IS NOT NULL
             FROM orders WHERE id = ?1",
        )?
        .query_row([order_id], |row| {
            Ok(Head {
                status: row.get(0)?,
                branch_id: row.get(1)?,
                held_by: row.get(2)?,
                revision: row.get(3)?,
                closed: row.get(4)?,
            })
        })
        .optional()?)
}

/// The order a step builds on. It has to be here, and this branch's.
fn existing(conn: &Connection, till: &Identity, order_id: &str) -> Result<Head, StoreError> {
    let head = head(conn, order_id)?.ok_or_else(|| invalid("This till does not have that order"))?;
    if head.branch_id != till.branch_id.to_string() {
        return Err(invalid("The order belongs to another branch"));
    }
    Ok(head)
}

/// Checks one step, writes its rows, and returns the event payload to send.
fn apply_step(
    conn: &Connection,
    till: &Identity,
    seller: UserId,
    order: OrderId,
    step: &OrderStep,
) -> Result<String, StoreError> {
    match step.type_ {
        TillEventType::OrderSaved => save(conn, till, seller, order, step),
        TillEventType::OrderEdited => edit(conn, till, seller, order, step),
        TillEventType::OrderMoved => move_order(conn, till, seller, order, step),
        TillEventType::PaymentRecorded => pay(conn, till, seller, order, step),
        // An opened drawer is no change to an order; Rust records it itself.
        TillEventType::DrawerOpened | TillEventType::Other(_) => {
            Err(invalid("The till does not know this kind of change"))
        }
    }
}

fn parse<T: DeserializeOwned>(payload: Value) -> Result<T, StoreError> {
    serde_json::from_value(payload).map_err(|error| {
        // The text can quote what was typed, so only the kind of mistake is told.
        invalid(format!(
            "The change does not match its contract ({:?})",
            error.classify()
        ))
    })
}

fn text(payload: &impl Serialize) -> Result<String, StoreError> {
    Ok(serde_json::to_string(payload)?)
}

fn save(
    conn: &Connection,
    till: &Identity,
    seller: UserId,
    order: OrderId,
    step: &OrderStep,
) -> Result<String, StoreError> {
    let phase = phase_of(step)?;
    let mut payload = step.payload.clone();
    let id = order.to_string();
    if head(conn, &id)?.is_some() {
        return Err(invalid("This order was saved before"));
    }
    let seq: i64 = conn
        .prepare_cached("UPDATE counters SET next_order_seq = next_order_seq + 1 RETURNING next_order_seq - 1")?
        .query_row([], |row| row.get(0))?;
    if let Value::Object(map) = &mut payload {
        map.insert("orderSeq".to_owned(), Value::from(seq));
    }
    let payload: OrderSavedPayload = parse(payload)?;
    let rows = &payload.order;
    check_transition(&payload.transition, order)?;
    acts(seller, payload.transition.user_id)?;
    acts(seller, Some(rows.order.user_id))?;
    if rows.order.id != order || rows.order.branch_id != till.branch_id || payload.transition.from.is_some() {
        return Err(invalid("The order is not a new one of this till's branch"));
    }
    let mut row = json_row(&rows.order)?;
    row.entry("pricingVersion").or_insert(Value::from(1));
    row.insert("status".to_owned(), Value::String(payload.transition.to.to_string()));
    row.insert("tillId".to_owned(), Value::String(till.till_id.to_string()));
    row.insert("tillCode".to_owned(), Value::String(till.code.clone()));
    row.insert("heldByTillId".to_owned(), Value::String(till.till_id.to_string()));
    row.insert("orderSeq".to_owned(), Value::from(seq));
    row.insert("paidTotal".to_owned(), Value::from(0));
    row.insert("revision".to_owned(), Value::from(1));
    write_row(conn, "orders", &row)?;
    write_children(conn, rows)?;
    set_phase(conn, &payload.transition, phase)?;
    text(&payload)
}

fn edit(
    conn: &Connection,
    till: &Identity,
    seller: UserId,
    order: OrderId,
    step: &OrderStep,
) -> Result<String, StoreError> {
    let payload: OrderEditedPayload = parse(step.payload.clone())?;
    // The order's own `userId` is whoever sold it first, so only the editor is checked.
    acts(seller, Some(payload.user_id))?;
    let id = order.to_string();
    let rows = &payload.order;
    let stored = existing(conn, till, &id)?;
    if rows.order.id != order {
        return Err(invalid("The change is about another order"));
    }
    if stored.closed {
        return Err(invalid("The order is closed"));
    }
    if stored.held_by != Some(till.till_id.to_string()) {
        return Err(StoreError::rule("not_holder", "Another till has this order open"));
    }
    if stored.revision != i64::try_from(payload.base_revision.get()).unwrap_or(i64::MAX) {
        return Err(StoreError::rule(
            "stale_revision",
            "The order changed meanwhile. Open it again",
        ));
    }
    let known: Vec<String> = conn
        .prepare_cached("SELECT id FROM order_items WHERE order_id = ?1")?
        .query_map([&id], |row| row.get(0))?
        .collect::<Result<_, _>>()?;
    if known
        .iter()
        .any(|item| rows.items.iter().all(|row| row.id.to_string() != *item))
    {
        return Err(invalid("The edit leaves out a line the order has"));
    }
    mark_missing_removed(conn, &id, rows)?;
    write_children(conn, rows)?;
    let own = &rows.order;
    conn.prepare_cached(
        "UPDATE orders SET customer_id = ?2, subtotal = ?3, discount_total = ?4, tax_total = ?5, total = ?6,
         pricing_version = ?7, note = ?8, revision = revision + 1 WHERE id = ?1",
    )?
    .execute(params![
        id,
        own.customer_id.map(|customer| customer.to_string()),
        own.subtotal.minor(),
        own.discount_total.minor(),
        own.tax_total.minor(),
        own.total.minor(),
        own.pricing_version.map_or(1, |v| i64::try_from(v.get()).unwrap_or(1)),
        own.note
    ])?;
    text(&payload)
}

fn move_order(
    conn: &Connection,
    till: &Identity,
    seller: UserId,
    order: OrderId,
    step: &OrderStep,
) -> Result<String, StoreError> {
    let phase = phase_of(step)?;
    let payload: OrderMovedPayload = parse(step.payload.clone())?;
    check_transition(&payload.transition, order)?;
    acts(seller, payload.transition.user_id)?;
    let stored = existing(conn, till, &order.to_string())?;
    let from = payload.transition.from.as_ref().map(ToString::to_string);
    if from != Some(stored.status) {
        // A pull moved it since the screen was drawn.
        return Err(StoreError::rule(
            "stale_revision",
            "The order changed meanwhile. Open it again",
        ));
    }
    conn.prepare_cached("UPDATE orders SET status = ?2 WHERE id = ?1")?
        .execute(params![order.to_string(), payload.transition.to.to_string()])?;
    set_phase(conn, &payload.transition, phase)?;
    text(&payload)
}

fn pay(
    conn: &Connection,
    till: &Identity,
    seller: UserId,
    order: OrderId,
    step: &OrderStep,
) -> Result<String, StoreError> {
    let payload: PaymentRecordedPayload = parse(step.payload.clone())?;
    let id = order.to_string();
    if payload.payment.order_id != order {
        return Err(invalid("The payment is for another order"));
    }
    acts(seller, payload.payment.user_id)?;
    existing(conn, till, &id)?;
    let payment_id = payload.payment.id.to_string();
    if super::exists(conn, "SELECT 1 FROM payments WHERE id = ?1", [&payment_id])? {
        return Err(invalid("This payment was saved before"));
    }
    let mut row = json_row(&payload.payment)?;
    row.insert("tillId".to_owned(), Value::String(till.till_id.to_string()));
    write_row(conn, "payments", &row)?;
    conn.prepare_cached(
        "UPDATE orders SET paid_total =
           (SELECT coalesce(sum(amount), 0) FROM payments WHERE order_id = ?1 AND status = 'succeeded') WHERE id = ?1",
    )?
    .execute([&id])?;
    text(&payload)
}

/// Whoever a step names must be the person logged in (spec 0009, AC-17). Naming nobody is refused too.
fn acts(seller: UserId, named: Option<UserId>) -> Result<(), StoreError> {
    if named == Some(seller) {
        Ok(())
    } else {
        Err(seller_mismatch())
    }
}

fn phase_of(step: &OrderStep) -> Result<OrderStepPhase, StoreError> {
    step.phase
        .ok_or_else(|| invalid("A move has to say whether it closes the order"))
}

fn check_transition(transition: &OrderTransition, order: OrderId) -> Result<(), StoreError> {
    if transition.order_id == order {
        Ok(())
    } else {
        Err(invalid("The move is about another order"))
    }
}

/// Records when the order closed, as the flow in the webview decided it.
fn set_phase(conn: &Connection, transition: &OrderTransition, phase: OrderStepPhase) -> Result<(), StoreError> {
    let (id, at) = (transition.order_id.to_string(), transition.occurred_at.to_string());
    match phase {
        OrderStepPhase::Open => {}
        OrderStepPhase::Completed => {
            conn.prepare_cached("UPDATE orders SET completed_at = ?2 WHERE id = ?1")?
                .execute([id, at])?;
        }
        OrderStepPhase::Voided => {
            let by = transition.user_id.map(|user| user.to_string());
            conn.prepare_cached("UPDATE orders SET voided_at = ?2, voided_by_user_id = ?3 WHERE id = ?1")?
                .execute(params![id, at, by])?;
        }
    }
    Ok(())
}

/// Writes an order's lines, modifiers, taxes and discounts. A row that was marked removed and is back loses the mark.
fn write_children(conn: &Connection, rows: &OrderRows) -> Result<(), StoreError> {
    let order_id = Value::String(rows.order.id.to_string());
    for item in &rows.items {
        let mut row = json_row(item)?;
        row.insert("orderId".to_owned(), order_id.clone());
        write_row(conn, "order_items", &row)?;
    }
    for modifier in &rows.modifiers {
        write_row(conn, "order_item_modifiers", &json_row(modifier)?)?;
    }
    for tax in &rows.taxes {
        write_row(conn, "order_item_taxes", &json_row(tax)?)?;
    }
    for discount in &rows.discounts {
        let mut row = json_row(discount)?;
        row.insert("orderId".to_owned(), order_id.clone());
        row.entry("position").or_insert(Value::from(0));
        write_row(conn, "order_discounts", &row)?;
    }
    Ok(())
}

/// Marks the modifiers, taxes and discounts an edit left out. `write_children` clears the mark on the ones it kept.
fn mark_missing_removed(conn: &Connection, order_id: &str, rows: &OrderRows) -> Result<(), StoreError> {
    let of_items = "order_item_id IN (SELECT id FROM order_items WHERE order_id = ?1)";
    let kept: [(&str, &str, Vec<String>); 3] = [
        (
            "order_item_modifiers",
            of_items,
            rows.modifiers.iter().map(|row| row.id.to_string()).collect(),
        ),
        (
            "order_item_taxes",
            of_items,
            rows.taxes.iter().map(|row| row.id.to_string()).collect(),
        ),
        (
            "order_discounts",
            "order_id = ?1",
            rows.discounts.iter().map(|row| row.id.to_string()).collect(),
        ),
    ];
    let at = Timestamp::now().to_string();
    for (table, of_order, ids) in kept {
        conn.prepare_cached(&format!(
            "UPDATE {table} SET removed_at = ?2
             WHERE {of_order} AND removed_at IS NULL AND id NOT IN (SELECT value FROM json_each(?3))"
        ))?
        .execute(params![order_id, at, serde_json::to_string(&ids)?])?;
    }
    Ok(())
}
