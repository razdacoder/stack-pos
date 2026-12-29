//! The outbox: every event this till recorded, until 30 days after the server confirmed it.

use std::collections::{BTreeSet, HashMap};

use pos_types::open::PushOutcome;
use pos_types::sync::{SyncPushResponse, TillEvent};
use pos_types::{SafeCount, Timestamp, ids::TillId};
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use sync_protocol::{MAX_BATCH_EVENTS, batch_len};

use super::identity::id;
use super::{Store, StoreError, now};

/// What an event of a sale is about.
pub(super) const ORDER: &str = "order";
/// What `drawer.opened` is about (spec 0010).
pub(super) const DRAWER_OPENING: &str = "drawer_opening";

/// Events that can go to the server together: they were all recorded under one till identity.
#[derive(Debug)]
pub struct Batch {
    pub till_id: TillId,
    pub events: Vec<TillEvent>,
}

/// What the server has not confirmed yet. People count sales, so everything but `any` is about orders only.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct UnsentSummary {
    pub sales: SafeCount,
    pub stuck: SafeCount,
    pub oldest_at: Option<Timestamp>,
    /// Whether any event waits, also one that is no sale. Nothing may be wiped before it is sent.
    pub any: bool,
}

/// Adds one event to the outbox, inside the transaction it belongs to.
pub(super) fn record(
    conn: &Connection,
    till_id: &str,
    entity: &str,
    entity_id: &str,
    kind: &str,
    payload: &str,
) -> Result<(), StoreError> {
    let seq: i64 = conn
        .prepare_cached("UPDATE counters SET next_event_seq = next_event_seq + 1 RETURNING next_event_seq - 1")?
        .query_row([], |row| row.get(0))?;
    conn.prepare_cached(
        "INSERT INTO outbox (seq, event_id, till_id, entity, entity_id, type, payload, state, recorded_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'queued', ?8)",
    )?
    .execute(params![
        seq,
        uuid::Uuid::now_v7().to_string(),
        till_id,
        entity,
        entity_id,
        kind,
        payload,
        now()
    ])?;
    Ok(())
}

pub(super) fn has_unconfirmed(conn: &Connection, order_id: &str) -> Result<bool, StoreError> {
    super::exists(
        conn,
        "SELECT 1 FROM outbox WHERE entity_id = ?1 AND state <> 'confirmed' LIMIT 1",
        [order_id],
    )
}

/// An event waiting to be sent.
struct Waiting {
    seq: i64,
    event_id: String,
    till_id: String,
    entity: String,
    entity_id: String,
    kind: String,
    payload: String,
}

impl Store {
    /// The next events to send, oldest first. Older identities go before the current one. An order with a stuck event
    /// waits, and so do the orders in `skip`.
    pub fn next_batch(&self, skip: &BTreeSet<String>) -> Result<Option<Batch>, StoreError> {
        // Event numbers go on across pairings, so the oldest waiting event names the oldest identity.
        let mut statement = self.conn.prepare_cached(
            "SELECT seq, event_id, till_id, entity, entity_id, type, payload FROM outbox o
             WHERE state = 'queued'
               AND NOT EXISTS (SELECT 1 FROM outbox s WHERE s.entity_id = o.entity_id AND s.state = 'stuck')
             ORDER BY seq",
        )?;
        let mut rows = statement.query([])?;
        let mut waiting: Vec<Waiting> = Vec::new();
        let mut bytes = 0;
        while waiting.len() < MAX_BATCH_EVENTS && bytes <= sync_protocol::MAX_BATCH_BYTES {
            let Some(row) = rows.next()? else { break };
            let next = Waiting {
                seq: row.get(0)?,
                event_id: row.get(1)?,
                till_id: row.get(2)?,
                entity: row.get(3)?,
                entity_id: row.get(4)?,
                kind: row.get(5)?,
                payload: row.get(6)?,
            };
            if skip.contains(&next.entity_id) {
                continue;
            }
            if waiting.first().is_some_and(|first| first.till_id != next.till_id) {
                break;
            }
            bytes += next.payload.len();
            waiting.push(next);
        }
        waiting.truncate(batch_len(waiting.iter().map(|event| event.payload.len())));
        let Some(first) = waiting.first() else { return Ok(None) };
        let till_id = id(&first.till_id)?;
        let events = waiting
            .into_iter()
            .map(|event| {
                Ok(TillEvent {
                    id: id(&event.event_id)?,
                    seq: SafeCount::new(event.seq).map_err(|_| StoreError::corrupt("event number".to_owned()))?,
                    entity: event.entity,
                    entity_id: id(&event.entity_id)?,
                    type_: event.kind.into(),
                    payload: serde_json::from_str(&event.payload)?,
                })
            })
            .collect::<Result<Vec<_>, StoreError>>()?;
        Ok(Some(Batch { till_id, events }))
    }

    /// Takes in what became of a pushed batch. Returns the orders (or other entities) to leave alone for now, because the server asked for
    /// them again later.
    pub fn confirm(&mut self, sent: &Batch, answer: &SyncPushResponse) -> Result<BTreeSet<String>, StoreError> {
        let outcomes: HashMap<String, &PushOutcome> = answer
            .results
            .iter()
            .map(|result| (result.event_id.to_string(), &result.outcome))
            .collect();
        let mut later = BTreeSet::new();
        let mut confirmed = BTreeSet::new();
        let at = now();
        let tx = self.conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        for event in &sent.events {
            let (event_id, entity_id) = (event.id.to_string(), event.entity_id.to_string());
            let outcome = outcomes.get(&event_id).copied();
            match outcome {
                Some(done @ (PushOutcome::Applied | PushOutcome::Conflict | PushOutcome::Parked)) => {
                    tx.prepare_cached(
                        "UPDATE outbox SET state = 'confirmed', outcome = ?2, confirmed_at = ?3, last_error = NULL,
                         attempts = attempts + 1 WHERE event_id = ?1",
                    )?
                    .execute(params![event_id, done.as_str(), at])?;
                    if event.entity == ORDER {
                        tx.prepare_cached("INSERT INTO refresh_orders (order_id) VALUES (?1) ON CONFLICT DO NOTHING")?
                            .execute([&entity_id])?;
                        confirmed.insert(entity_id);
                    }
                }
                // `retry`, a word a newer server may use, or no answer at all: send it again.
                _ => {
                    tx.prepare_cached(
                        "UPDATE outbox SET attempts = attempts + 1, last_error = 'retry' WHERE event_id = ?1",
                    )?
                    .execute([&event_id])?;
                    later.insert(entity_id);
                }
            }
        }
        tx.execute("UPDATE sync_state SET last_push_at = ?1", [&at])?;
        tx.commit()?;
        for order_id in confirmed {
            self.touch(&order_id);
        }
        Ok(later)
    }

    /// The server can't read this event at all: hold back its order until someone looks (spec 0008, *Push*).
    pub fn mark_stuck(&self, event: &TillEvent, code: &str) -> Result<(), StoreError> {
        self.conn.execute(
            "UPDATE outbox SET state = 'stuck', attempts = attempts + 1, last_error = ?2 WHERE event_id = ?1",
            params![event.id.to_string(), code],
        )?;
        Ok(())
    }

    /// Tries stuck events again, after Sync now or an app update.
    pub fn release_stuck(&self) -> Result<(), StoreError> {
        self.conn
            .execute("UPDATE outbox SET state = 'queued' WHERE state = 'stuck'", [])?;
        Ok(())
    }

    /// What the server has not confirmed: orders, never events, because that is what a cashier counts.
    pub fn unsent(&self) -> Result<UnsentSummary, StoreError> {
        let (sales, stuck, oldest, any): (i64, i64, Option<String>, bool) = self
            .conn
            .prepare_cached(
                "SELECT count(DISTINCT CASE WHEN entity = 'order' THEN entity_id END),
                        count(DISTINCT CASE WHEN entity = 'order' AND state = 'stuck' THEN entity_id END),
                        min(CASE WHEN entity = 'order' THEN recorded_at END), count(*) > 0
                 FROM outbox WHERE state <> 'confirmed'",
            )?
            .query_row([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)))?;
        let count = |n| SafeCount::new(n).map_err(|_| StoreError::corrupt("unsent count".to_owned()));
        Ok(UnsentSummary {
            sales: count(sales)?,
            stuck: count(stuck)?,
            oldest_at: oldest.and_then(|at| Timestamp::parse(&at).ok()),
            any,
        })
    }

    /// A newer app may send what an older one could not: after an update, stuck events get another try.
    pub fn note_version(&self, version: &str) -> Result<(), StoreError> {
        let changed = self.conn.execute(
            "UPDATE sync_state SET app_version = ?1 WHERE app_version IS NOT ?1",
            [version],
        )?;
        if changed > 0 {
            self.release_stuck()?;
        }
        Ok(())
    }

    /// Has the server confirmed every event of this order?
    pub fn is_settled(&self, order_id: &str) -> Result<bool, StoreError> {
        Ok(!has_unconfirmed(&self.conn, order_id)?)
    }

    /// Whether anything waits to be sent.
    pub fn has_queued(&self) -> Result<bool, StoreError> {
        Ok(self
            .conn
            .prepare_cached("SELECT 1 FROM outbox WHERE state = 'queued' LIMIT 1")?
            .query_row([], |_| Ok(()))
            .optional()?
            .is_some())
    }
}
