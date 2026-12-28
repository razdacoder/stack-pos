//! What the till does with each kind of no (spec 0008, the table under *The sync loop*).

use std::time::Duration;

use pos_types::SafeCount;
use sync_protocol::{Backoff, CallError, codes};

use super::connect::SyncError;
use crate::store::StoreError;
use crate::till::{Signal, Till};

const TOKEN_TROUBLE: Duration = Duration::from_secs(5 * 60);
const VERSION_TROUBLE: Duration = Duration::from_secs(15 * 60);

impl Till {
    /// Records what went wrong and says how long to wait. The till keeps selling, whatever it is, unless the server
    /// switched it off.
    pub(super) async fn after_failure(&self, error: &SyncError, backoff: &mut Backoff) -> Duration {
        let call = match error {
            SyncError::Store(error) => {
                tracing::error!(%error, "sync could not use the store");
                return backoff.next_delay(None);
            }
            SyncError::Call(call) => call,
        };
        self.set_online(matches!(call, CallError::Refused(_)));
        // Only our own error codes count, so a hotel login page can't lock a till.
        let (block, wait) = match call.code() {
            Some(codes::TILL_UNKNOWN) => (Some(codes::TILL_UNKNOWN), TOKEN_TROUBLE),
            Some(codes::TILL_REVOKED) => {
                if let Err(error) = self.lock().await {
                    tracing::error!(%error, "the till could not be locked");
                }
                (None, TOKEN_TROUBLE)
            }
            Some(codes::SERVER_BEHIND) => (Some(codes::SERVER_BEHIND), VERSION_TROUBLE),
            Some(codes::UPGRADE_REQUIRED) => (Some(codes::UPGRADE_REQUIRED), VERSION_TROUBLE),
            _ => (None, backoff.next_delay(call.retry_after())),
        };
        tracing::info!(error = %call, wait_s = wait.as_secs(), "sync has to wait");
        self.show_trouble(block, Some(call.to_string()), call.code().is_none())
            .await;
        wait
    }

    /// Saves what the status shows. A dead network says nothing about a block, so it leaves that alone.
    async fn show_trouble(&self, block: Option<&'static str>, error: Option<String>, keep_block: bool) {
        let saved = self
            .with_slot(move |slot| {
                let crate::till::Slot::Open(store) = slot else {
                    return Ok(());
                };
                let kept = if keep_block { store.sync_state()?.block } else { None };
                store.set_trouble(block.or(kept.as_deref()), error.as_deref())
            })
            .await;
        if let Err(error) = saved {
            tracing::error!(%error, "the sync state could not be saved");
        }
        self.signal(Signal::SyncStatus);
    }

    /// Something worked: nothing holds sync back any more.
    pub(super) async fn clear_trouble(&self) {
        self.set_online(true);
        self.show_trouble(None, None, false).await;
    }

    /// The server switched this till off: delete everything but the unsent sales, and all of it once there are none.
    async fn lock(&self) -> Result<(), StoreError> {
        let locked = self
            .with_store(|store| {
                let already = store.identity()?.is_some_and(|till| till.revoked);
                if !already {
                    store.lock()?;
                }
                Ok(!already)
            })
            .await?;
        if locked {
            tracing::warn!("this till was switched off");
            for signal in [Signal::Orders, Signal::Modules, Signal::Branding] {
                self.signal(signal);
            }
        }
        self.wipe_when_done().await?;
        Ok(())
    }

    /// Wipes a switched off till that has nothing left to send. Returns true when it did.
    pub(super) async fn wipe_when_done(&self) -> Result<bool, StoreError> {
        let done = self
            .with_store(|store| {
                Ok(store.identity()?.is_some_and(|till| till.revoked) && store.unsent()?.sales == SafeCount::ZERO)
            })
            .await?;
        if done {
            self.wipe().await?;
        }
        Ok(done)
    }
}
