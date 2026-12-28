//! The sync loop (spec 0008): one task owns the network. Pushing and pulling take turns waiting inside it, and may
//! overlap. A sale never waits for either.

mod connect;
mod pairing;
mod pull;
mod push;
mod take_over;
mod trouble;

use std::sync::Arc;
use std::time::Duration;

use tokio::sync::Notify;
use tokio::time::{Instant, sleep, sleep_until};

use crate::till::Till;

/// How often a till looks for changes when nothing else wakes it.
const EVERY: Duration = Duration::from_secs(15);

/// Runs for as long as the app does.
pub async fn run(till: Arc<Till>) {
    tokio::join!(push::run(&till), pull::run(&till));
}

/// Waits until there is a reason to try again. After a failure only the time or a person ends the wait; otherwise new
/// work does too. Returns true when a person asked.
async fn rest(wait: Option<Duration>, wake: &Notify, now: &Notify) -> bool {
    match wait {
        Some(wait) => {
            let until = Instant::now() + wait;
            tokio::select! {
                () = now.notified() => true,
                () = sleep_until(until) => false,
            }
        }
        None => tokio::select! {
            () = now.notified() => true,
            () = wake.notified() => false,
            () = sleep(EVERY) => false,
        },
    }
}

impl Till {
    /// Sync now: tries stuck events again and skips every wait.
    pub async fn sync_now(&self) -> Result<(), crate::store::StoreError> {
        self.reopen().await?;
        self.with_slot(|slot| match slot {
            crate::till::Slot::Open(store) => store.release_stuck(),
            _ => Ok(()),
        })
        .await?;
        self.hurry();
        Ok(())
    }

    /// Skips the current waits.
    pub(crate) fn hurry(&self) {
        self.push_now.notify_one();
        self.pull_now.notify_one();
    }
}
