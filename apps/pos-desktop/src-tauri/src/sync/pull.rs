//! Downloading what changed.

use pos_types::sync::SyncPullRequest;
use pos_types::{SafeCount, Timestamp};
use serde_json::Value;
use sync_protocol::{Backoff, CallError, PullStream};

use super::connect::{SyncError, envelope};
use super::rest;
use crate::store::{JsonRow, PulledChanges, mirror_table};
use crate::till::{Signal, Till};

/// Asks for changes every 15 seconds, and whenever there may be some, until the app ends.
pub(super) async fn run(till: &Till) {
    let mut backoff = Backoff::default();
    loop {
        let wait = match till.pull_once().await {
            Ok(false) => None,
            Ok(true) => {
                backoff.reset();
                till.clear_trouble().await;
                None
            }
            Err(error) => Some(till.after_failure(&error, &mut backoff).await),
        };
        if rest(wait, &till.pull_wake, &till.pull_now).await {
            backoff.reset();
        }
    }
}

/// A download as it comes in, checked line by line.
#[derive(Default)]
struct Reader {
    changes: PulledChanges,
    server_time: Option<Timestamp>,
    rows: i64,
    ended: bool,
}

fn damaged(what: &str) -> CallError {
    CallError::Unreachable {
        reason: format!("The download could not be read: {what}"),
        retry_after: None,
    }
}

impl Reader {
    /// Takes in one line. Line types and tables this app does not know are left out, but counted.
    fn accept(&mut self, line: Value) -> Result<(), CallError> {
        let Value::Object(mut line) = line else {
            return Err(damaged("a line"));
        };
        let kind = line.get("type").and_then(Value::as_str).unwrap_or_default().to_owned();
        if self.ended {
            return Err(damaged("something after the end"));
        }
        if self.server_time.is_none() && kind != "start" {
            return Err(damaged("no start"));
        }
        match kind.as_str() {
            "start" => {
                self.changes.epoch = text(&line, "epoch")?;
                self.changes.full = line
                    .get("full")
                    .and_then(Value::as_bool)
                    .ok_or_else(|| damaged("start"))?;
                let time = Timestamp::parse(&text(&line, "serverTime")?).map_err(|_| damaged("start"))?;
                self.server_time = Some(time);
            }
            "order" => {
                let order = text(&line, "orderId")?.parse().map_err(|_| damaged("order"))?;
                self.changes.orders.push((order, text(&line, "state")?.into()));
            }
            "row" => {
                self.rows += 1;
                let Some(table) = mirror_table(&text(&line, "table")?) else {
                    return Ok(());
                };
                let row = line.remove("row").unwrap_or_default();
                table.check(&row).map_err(|_| damaged(table.name))?;
                let Value::Object(row) = row else {
                    return Err(damaged(table.name));
                };
                self.changes.rows.push((table.name, row));
            }
            "end" => {
                self.changes.cursor = text(&line, "cursor")?;
                let count = line.get("rowCount").and_then(Value::as_i64);
                if count != Some(self.rows) {
                    return Err(damaged("rows are missing"));
                }
                self.ended = true;
            }
            _ => {}
        }
        Ok(())
    }

    /// The whole download, once `end` came.
    fn finish(self) -> Result<PulledChanges, CallError> {
        if self.ended {
            Ok(self.changes)
        } else {
            Err(damaged("it stopped halfway"))
        }
    }
}

fn text(line: &JsonRow, property: &str) -> Result<String, CallError> {
    line.get(property)
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| damaged(property))
}

impl Till {
    /// One pull, saved whole or not at all. False when there was nothing to pull for: not paired, or switched off.
    pub(super) async fn pull_once(&self) -> Result<bool, SyncError> {
        let _alone = self.pulling.lock().await;
        let Some(link) = self.link().await? else {
            return Ok(false);
        };
        if link.till.revoked {
            return Ok(false);
        }
        let start = self.with_store(|store| store.pull_start()).await?;
        let request = SyncPullRequest {
            envelope: envelope(link.till.till_id),
            health: link.health,
            cursor: start.cursor.clone(),
            epoch: start.epoch.clone(),
            refresh_order_ids: start.refresh.clone(),
        };
        let sent_at = Timestamp::now();
        let stream = link.client.pull(&link.token, &request).await?;
        let changes = self.read(stream, sent_at).await?;
        let (rows, full) = (changes.rows.len(), changes.full);
        let new_epoch = start.epoch.as_ref().is_some_and(|epoch| *epoch != changes.epoch);
        let applied = self.with_store(move |store| store.apply_pull(&start, &changes)).await?;
        if rows > 0 || full {
            tracing::info!(rows, full, resend = applied.resend, "pulled");
        }
        for (changed, signal) in [
            (applied.orders, Signal::Orders),
            (applied.modules, Signal::Modules),
            (applied.branding, Signal::Branding),
            (applied.staff, Signal::Staff),
            (applied.catalog, Signal::Catalog),
        ] {
            if changed {
                self.signal(signal);
            }
        }
        if applied.resend || new_epoch {
            self.push_wake.notify_one();
        }
        self.fetch_logo(&link.client).await?;
        Ok(true)
    }

    async fn read(&self, mut stream: PullStream, sent_at: Timestamp) -> Result<PulledChanges, SyncError> {
        let mut reader = Reader::default();
        while let Some(line) = stream.next_line().await? {
            let starting = reader.server_time.is_none();
            reader.accept(line)?;
            if starting && let Some(server) = reader.server_time {
                self.set_online(true);
                self.note_clock(sent_at, server).await?;
            }
        }
        Ok(reader.finish()?)
    }

    /// Downloads the logo when the business has a new one. A failure costs nothing: the next pull tries again.
    async fn fetch_logo(&self, client: &sync_protocol::ApiClient) -> Result<(), SyncError> {
        let Some(key) = self.with_store(|store| store.logo_wanted()).await? else {
            return Ok(());
        };
        match client.logo().await {
            Ok(Some(logo)) if SafeCount::new(logo.width).is_ok_and(|w| w > SafeCount::ZERO) && logo.height > 0 => {
                self.with_store(move |store| store.cache_logo(&key, &logo)).await?;
                self.signal(Signal::Branding);
            }
            Ok(_) => {}
            Err(error) => tracing::info!(%error, "the logo could not be downloaded yet"),
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn read(lines: &[Value]) -> Result<PulledChanges, CallError> {
        let mut reader = Reader::default();
        for line in lines {
            reader.accept(line.clone())?;
        }
        reader.finish()
    }

    fn start() -> Value {
        json!({ "type": "start", "epoch": "e", "full": true, "serverTime": "2026-12-24T10:00:00.000Z" })
    }

    fn end(rows: i64) -> Value {
        json!({ "type": "end", "cursor": "9", "rowCount": rows })
    }

    #[test]
    fn skips_what_it_does_not_know_but_counts_it() {
        let role = json!({ "id": pos_types::ids::RoleId::new(), "key": "owner", "name": "Owner", "permissions": [],
            "isSystem": true, "newerField": 1 });
        let changes = read(&[
            start(),
            json!({ "type": "hint", "about": "later" }),
            json!({ "type": "row", "table": "newer_table", "row": { "a": 1 } }),
            json!({ "type": "row", "table": "roles", "row": role }),
            end(2),
        ])
        .unwrap();
        assert_eq!(changes.rows.len(), 1);
        assert_eq!((changes.cursor.as_str(), changes.full), ("9", true));
    }

    #[test]
    fn a_download_that_is_not_whole_is_refused() {
        let bad_row = json!({ "type": "row", "table": "roles", "row": { "id": "not an id" } });
        for lines in [
            vec![],
            vec![start()],
            vec![end(0)],
            vec![start(), end(1)],
            vec![start(), end(0), start()],
        ] {
            assert!(read(&lines).is_err(), "{lines:?}");
        }
        let error = read(&[start(), bad_row, end(1)]).unwrap_err();
        assert!(error.to_string().contains("roles"), "{error}");
    }
}
