//! What every request to the server needs: where it is, who we are, and how we are doing.

use pos_types::sync::{SyncEnvelope, TillHealth};
use pos_types::{PROTOCOL_VERSION, Timestamp, ids::TillId};
use sync_protocol::{ApiClient, CallError, Url, clock_drift_ms};

use crate::store::secrets::DEVICE_TOKEN;
use crate::store::{Identity, StoreError};
use crate::till::Till;

/// One request's connection to the server.
pub(super) struct Link {
    pub client: ApiClient,
    pub token: String,
    pub till: Identity,
    pub health: TillHealth,
}

/// Why a request could not be made or did not work.
#[derive(Debug)]
pub(super) enum SyncError {
    Call(CallError),
    Store(StoreError),
}

impl From<CallError> for SyncError {
    fn from(error: CallError) -> Self {
        SyncError::Call(error)
    }
}

impl From<StoreError> for SyncError {
    fn from(error: StoreError) -> Self {
        SyncError::Store(error)
    }
}

/// The protocol this app speaks.
pub(super) fn protocol_version() -> std::num::NonZeroU64 {
    std::num::NonZeroU64::new(PROTOCOL_VERSION).unwrap_or(std::num::NonZeroU64::MIN)
}

/// The header of a request sent now for `till`.
pub(super) fn envelope(till: TillId) -> SyncEnvelope {
    SyncEnvelope {
        protocol_version: protocol_version(),
        till_id: till,
        sent_at: Timestamp::now(),
    }
}

impl Till {
    /// The connection of the paired till, or `None` when it is not paired or its store can't be read.
    pub(super) async fn link(&self) -> Result<Option<Link>, SyncError> {
        let secrets = std::sync::Arc::clone(self.secrets());
        let version = self.app_version().to_owned();
        let found = self
            .with_slot(move |slot| {
                let crate::till::Slot::Open(store) = slot else {
                    return Ok(None);
                };
                let Some(till) = store.identity()? else { return Ok(None) };
                // While a new pairing is under way the keychain already holds the new token; the old one is kept here.
                let token = match store.kept_token(till.till_id)? {
                    Some(token) => token,
                    None => secrets
                        .get(DEVICE_TOKEN)?
                        .ok_or_else(|| StoreError::rule("keychain_unavailable", "The till's token is gone"))?,
                };
                let unsent = store.unsent()?;
                let health = TillHealth {
                    app_version: version,
                    os: std::env::consts::OS.to_owned(),
                    unsent_count: unsent.sales,
                    oldest_unsent_at: unsent.oldest_at,
                    clock_drift_ms: store.sync_state()?.drift_ms,
                };
                Ok(Some((till, token, health)))
            })
            .await?;
        let Some((till, token, health)) = found else {
            return Ok(None);
        };
        let base =
            Url::parse(&till.server_url).map_err(|_| StoreError::Corrupt("till_identity.server_url".to_owned()))?;
        let client = ApiClient::new(base, self.app_version())?;
        Ok(Some(Link {
            client,
            token,
            till,
            health,
        }))
    }

    /// Remembers how far this computer's clock is off.
    pub(super) async fn note_clock(&self, sent: Timestamp, server: Timestamp) -> Result<(), StoreError> {
        match clock_drift_ms(sent, Timestamp::now(), server) {
            Some(drift) => self.with_store(move |store| store.set_drift(drift)).await,
            None => Ok(()),
        }
    }
}
