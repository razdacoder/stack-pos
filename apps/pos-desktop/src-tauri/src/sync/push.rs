//! Sending the outbox.

use std::collections::{BTreeSet, VecDeque};
use std::time::Duration;

use pos_types::sync::{SyncPullRequest, SyncPushRequest, TillHealth};
use pos_types::{SafeCount, Timestamp};
use sync_protocol::{Backoff, CallError, codes};

use super::connect::{Link, SyncError, envelope};
use super::rest;
use crate::store::Batch;
use crate::till::{Signal, Till};

/// Sends whatever waits, whenever there is something, until the app ends.
pub(super) async fn run(till: &Till) {
    let mut backoff = Backoff::default();
    let mut wait = None;
    let mut failing = false;
    loop {
        if wait.is_some() || till.with_store(|store| store.has_queued()).await.unwrap_or(false) {
            wait = match till.push_all().await {
                Ok(Sent::Nothing) => None,
                Ok(Sent::Everything) => {
                    if std::mem::take(&mut failing) {
                        till.clear_trouble().await;
                    }
                    backoff.reset();
                    None
                }
                // The server answered, but has to try some of it again.
                Ok(Sent::SomeLater) => Some(backoff.next_delay(None)),
                Err(error) => {
                    failing = true;
                    Some(till.after_failure(&error, &mut backoff).await)
                }
            };
        }
        if rest(wait, &till.push_wake, &till.push_now).await {
            backoff.reset();
            // A person asked, so a till with nothing queued is not left thinking it still waits.
            wait = wait.map(|_| Duration::ZERO);
        }
    }
}

/// Tells the dashboard that a switched off till has sent everything. Its last push still counted the sales it carried,
/// and no later request would put that right. The server refuses the pull, but keeps the report that comes with it.
/// Tried once: the sales are safe already, and the till is wiped.
async fn say_all_sent(link: Link) {
    let request = SyncPullRequest {
        envelope: envelope(link.till.till_id),
        health: TillHealth {
            unsent_count: SafeCount::ZERO,
            oldest_unsent_at: None,
            ..link.health
        },
        cursor: None,
        epoch: None,
        refresh_order_ids: Vec::new(),
    };
    if let Err(CallError::Unreachable { .. }) = link.client.pull(&link.token, &request).await {
        tracing::warn!("the server was not told that everything is sent");
    }
}

/// What one round of sending came to.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Sent {
    Nothing,
    Everything,
    SomeLater,
}

impl Till {
    /// Sends batch after batch until none are left.
    pub(super) async fn push_all(&self) -> Result<Sent, SyncError> {
        // Orders to leave alone until the next round.
        let mut later: BTreeSet<String> = BTreeSet::new();
        // A batch the server could not read, cut into single events.
        let mut singles: VecDeque<Batch> = VecDeque::new();
        let mut sent_any = false;
        let mut epoch_tries = 0;
        loop {
            let batch = match singles.pop_front() {
                Some(single) => {
                    if single
                        .events
                        .iter()
                        .any(|event| later.contains(&event.entity_id.to_string()))
                    {
                        continue;
                    }
                    Some(single)
                }
                None => {
                    let skip = later.clone();
                    self.with_slot(move |slot| match slot {
                        crate::till::Slot::Open(store) => store.next_batch(&skip),
                        _ => Ok(None),
                    })
                    .await?
                }
            };
            let Some(batch) = batch else {
                return Ok(match (sent_any, later.is_empty()) {
                    (_, false) => Sent::SomeLater,
                    (true, true) => Sent::Everything,
                    (false, true) => Sent::Nothing,
                });
            };
            let Some(link) = self.link().await? else {
                return Ok(Sent::Nothing);
            };
            // Nothing can be sold before the first download, so an outbox without an epoch has nothing to say.
            let Some(epoch) = self.with_store(|store| Ok(store.sync_state()?.epoch)).await? else {
                return Ok(Sent::Nothing);
            };
            let request = SyncPushRequest {
                envelope: envelope(batch.till_id),
                epoch,
                events: batch.events.clone(),
                health: link.health.clone(),
            };
            let sent_at = Timestamp::now();
            match link.client.push(&link.token, &request).await {
                Ok(answer) => {
                    sent_any = true;
                    self.set_online(true);
                    self.note_clock(sent_at, answer.server_time).await?;
                    let count = batch.events.len();
                    let retry = self.with_store(move |store| store.confirm(&batch, &answer)).await?;
                    tracing::info!(events = count, retry = retry.len(), "pushed");
                    later.extend(retry);
                    self.signal(Signal::SyncStatus);
                    self.signal(Signal::Orders);
                    self.pull_wake.notify_one();
                    if link.till.revoked && self.wipe_when_done().await? {
                        say_all_sent(link).await;
                    }
                }
                Err(CallError::Refused(refusal)) if matches!(refusal.status, 400 | 413) => {
                    self.set_online(true);
                    if batch.events.len() > 1 {
                        let till_id = batch.till_id;
                        singles.extend(batch.events.into_iter().map(|event| Batch {
                            till_id,
                            events: vec![event],
                        }));
                    } else if let Some(event) = batch.events.into_iter().next() {
                        tracing::warn!(event = %event.id, code = refusal.code, "the server can't read an event");
                        later.insert(event.entity_id.to_string());
                        self.with_store(move |store| store.mark_stuck(&event, &refusal.code))
                            .await?;
                        self.signal(Signal::SyncStatus);
                    }
                }
                Err(CallError::Refused(refusal)) if refusal.code == codes::EPOCH_CHANGED => {
                    self.set_online(true);
                    epoch_tries += 1;
                    let current = refusal
                        .details
                        .as_ref()
                        .and_then(|details| details.get("epoch")?.as_str())
                        .map(str::to_owned);
                    match current {
                        // A switched off till can't pull, so the answer itself has to do.
                        Some(epoch) if link.till.revoked && epoch_tries < 3 => {
                            self.with_store(move |store| store.set_epoch(&epoch)).await?;
                        }
                        _ if link.till.revoked => return Err(CallError::Refused(refusal).into()),
                        _ => {
                            self.with_store(|store| store.clear_cursor()).await?;
                            self.pull_wake.notify_one();
                            return Ok(Sent::Nothing);
                        }
                    }
                }
                // The server can't tell that this machine was that till. Those sales wait; newer ones don't wait for them.
                Err(CallError::Refused(refusal))
                    if refusal.code == codes::TILL_MISMATCH && batch.till_id != link.till.till_id =>
                {
                    self.set_online(true);
                    tracing::warn!(till = %batch.till_id, "the server refused the sales of an older till");
                    later.extend(batch.events.iter().map(|event| event.entity_id.to_string()));
                }
                Err(error) => return Err(error.into()),
            }
        }
    }
}
