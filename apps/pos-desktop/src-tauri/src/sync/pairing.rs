//! Pairing this machine (spec 0008, *Pairing*), and pointing it at another address.

use base64::Engine;
use pos_types::ErrorBody;
use pos_types::Timestamp;
use pos_types::sync::{PairTillRequest, PairTillResponse};
use sync_protocol::{AddressError, ApiClient, CallError, Url, codes, server_addresses};

use super::connect::protocol_version;
use crate::store::secrets::DEVICE_TOKEN;
use crate::store::{Identity, PreviousIdentity, StoreError};
use crate::till::{Signal, Till, random_bytes, rejected};

fn body(error: &StoreError) -> ErrorBody {
    error.to_body()
}

/// What a failed call looks like to the screen.
pub(super) fn call_body(error: &CallError) -> ErrorBody {
    match error {
        CallError::Unreachable { reason, .. } => rejected("server_unreachable", reason.clone()),
        CallError::Refused(refusal) => ErrorBody {
            details: refusal.details.clone(),
            ..rejected(&refusal.code, refusal.message.clone())
        },
    }
}

fn addresses(typed: &str) -> Result<Vec<Url>, ErrorBody> {
    server_addresses(typed).map_err(|error| {
        let code = match error {
            AddressError::Invalid => "address_invalid",
            AddressError::NeedsHttps => "address_needs_https",
        };
        rejected(code, error.to_string())
    })
}

/// `spt_` and 32 random bytes.
fn new_token() -> Result<String, StoreError> {
    let random = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(random_bytes()?);
    Ok(format!("spt_{random}"))
}

/// What a pairing starts from.
struct Asking {
    token: String,
    /// The token was already sent once and its answer never came.
    reused: bool,
    previous: Vec<PreviousIdentity>,
}

impl Till {
    /// Turns this machine into the till the code belongs to. A lost answer is safe: the same token goes again.
    pub async fn pair(&self, server_url: &str, code: &str) -> Result<(), ErrorBody> {
        let _alone = self.pairing.lock().await;
        let addresses = addresses(server_url)?;
        self.ensure_store().await.map_err(|error| body(&error))?;
        let mut asking = self.prepare_pairing().await.map_err(|error| body(&error))?;
        let mut answer = self.ask_to_pair(&addresses, code, &asking).await;
        if let Err(CallError::Refused(refusal)) = &answer {
            // The server did not take this token, so the next try must not depend on it. One that was sent before may
            // belong to another till already: that shows as a server error, and a fresh one settles it.
            let again = asking.reused && refusal.status >= 500;
            asking = self.fresh_token(asking.previous).await.map_err(|error| body(&error))?;
            if again {
                answer = self.ask_to_pair(&addresses, code, &asking).await;
            }
        }
        let (paired, address) = answer.map_err(|error| call_body(&error))?;
        self.with_store(move |store| store.become_till(&paired, address.as_str()))
            .await
            .map_err(|error| body(&error))?;
        tracing::info!("paired");
        self.set_online(true);
        for signal in [Signal::SyncStatus, Signal::Orders, Signal::Modules, Signal::Staff] {
            self.signal(signal);
        }
        self.hurry();
        Ok(())
    }

    /// Keeps the old identity and its token, then puts a new token in the keychain, all before anything is sent.
    async fn prepare_pairing(&self) -> Result<Asking, StoreError> {
        let secrets = std::sync::Arc::clone(self.secrets());
        self.with_store(move |store| {
            let old = store.identity()?;
            if let Some(till) = &old {
                may_replace(till, store.sync_state()?.block.as_deref())?;
            }
            let held = secrets.get(DEVICE_TOKEN)?;
            // With no identity, or one whose token was moved aside, the keychain holds the token of a pairing whose
            // answer never came.
            let pending = match &old {
                None => held,
                Some(till) if store.kept_token(till.till_id)?.is_some() => held,
                Some(_) => {
                    if let Some(token) = &held {
                        store.keep_identity(token)?;
                    }
                    None
                }
            };
            let reused = pending.is_some();
            let token = match pending {
                Some(token) => token,
                None => {
                    let token = new_token()?;
                    secrets.set(DEVICE_TOKEN, &token)?;
                    token
                }
            };
            Ok(Asking {
                token,
                reused,
                previous: store.previous_tills()?,
            })
        })
        .await
    }

    async fn fresh_token(&self, previous: Vec<PreviousIdentity>) -> Result<Asking, StoreError> {
        let secrets = std::sync::Arc::clone(self.secrets());
        self.with_store(move |_| {
            let token = new_token()?;
            secrets.set(DEVICE_TOKEN, &token)?;
            Ok(Asking {
                token,
                reused: false,
                previous,
            })
        })
        .await
    }

    /// Asks at each address in turn, until one of them is our server.
    async fn ask_to_pair(
        &self,
        addresses: &[Url],
        code: &str,
        asking: &Asking,
    ) -> Result<(PairTillResponse, Url), CallError> {
        let request = PairTillRequest {
            protocol_version: protocol_version(),
            code: code.to_owned(),
            token: asking.token.clone(),
            app_version: self.app_version().to_owned(),
            os: std::env::consts::OS.to_owned(),
            previous_tills: asking.previous.clone(),
        };
        let mut failure = CallError::Unreachable {
            reason: "The server can't be reached".to_owned(),
            retry_after: None,
        };
        for address in addresses {
            let sent_at = Timestamp::now();
            match ApiClient::new(address.clone(), self.app_version())?
                .pair(&request)
                .await
            {
                Ok(paired) => {
                    // Only the clock shown in the status depends on this.
                    let _ = self.note_clock(sent_at, paired.server_time).await;
                    return Ok((paired, address.clone()));
                }
                Err(error @ CallError::Unreachable { .. }) => failure = error,
                Err(refused) => return Err(refused),
            }
        }
        Err(failure)
    }

    /// Points a paired till at another address of its server, once something there answers like it.
    pub async fn set_server_address(&self, typed: &str) -> Result<(), ErrorBody> {
        let addresses = addresses(typed)?;
        let mut failure = rejected("server_unreachable", "The server can't be reached");
        for address in addresses {
            let client = ApiClient::new(address, self.app_version()).map_err(|error| call_body(&error))?;
            match client.is_server().await {
                Ok(()) => {
                    let url = client.base().to_string();
                    self.with_store(move |store| {
                        store
                            .identity()?
                            .ok_or_else(|| StoreError::rule("not_paired", "This till is not paired"))?;
                        store.set_server_url(&url)
                    })
                    .await
                    .map_err(|error| body(&error))?;
                    self.signal(Signal::SyncStatus);
                    self.hurry();
                    return Ok(());
                }
                Err(error) => failure = call_body(&error),
            }
        }
        Err(failure)
    }
}

/// A till that works keeps its identity for life. One that was switched off, or that the server forgot, may be
/// replaced.
fn may_replace(till: &Identity, block: Option<&str>) -> Result<(), StoreError> {
    if till.revoked || block == Some(codes::TILL_UNKNOWN) {
        Ok(())
    } else {
        Err(StoreError::rule("already_paired", "This till is already paired"))
    }
}
