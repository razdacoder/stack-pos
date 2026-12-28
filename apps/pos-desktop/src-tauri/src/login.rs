//! Logging in with a PIN (spec 0009, *PIN login on the till*). It needs no network: the hash is in the mirror.

use pos_types::Timestamp;
use pos_types::ids::UserId;
use pos_types::tauri::TillStaff;
use scrypt::Scrypt;
use scrypt::password_hash::PasswordVerifier;
use scrypt::password_hash::phc::PasswordHash;

use crate::store::StoreError;
use crate::till::{Slot, Till};

/// Whether the PIN is the one the server hashed. Slow on purpose, so never on the store's thread.
fn pin_matches(pin: &str, hash: &str) -> Result<bool, StoreError> {
    let hash = PasswordHash::new(hash).map_err(|_| StoreError::Corrupt("a PIN hash".to_owned()))?;
    Ok(Scrypt::default().verify_password(pin.as_bytes(), &hash).is_ok())
}

impl Till {
    /// Checks the PIN and remembers whose it was, in memory only.
    pub async fn log_in(&self, user: UserId, pin: String) -> Result<TillStaff, StoreError> {
        let _alone = self.logging_in.lock().await;
        let attempt = self
            .with_store(move |store| store.begin_pin_try(user, Timestamp::now()))
            .await?;
        let hash = attempt.pin_hash;
        let checked = hash.clone();
        let right = tokio::task::spawn_blocking(move || pin_matches(&pin, &checked))
            .await
            .map_err(|_| StoreError::Corrupt("the PIN check stopped".to_owned()))??;
        if !right {
            return Err(attempt.refusal);
        }
        self.with_store(move |store| store.finish_pin_try(user, &hash)).await
    }

    /// Locks the till. Works in any state, also with no store.
    pub async fn log_out(&self) -> Result<(), StoreError> {
        // A check that is still running must not log someone in after this.
        let _alone = self.logging_in.lock().await;
        self.with_slot(|slot| {
            if let Slot::Open(store) = slot {
                store.log_out();
            }
            Ok(())
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Made by the API's `PasswordHasher` with its own settings, so a change on either side shows here.
    const FROM_THE_SERVER: &str =
        "$scrypt$ln=17,r=8,p=1$tWWm+fXcpLay4frCXG8FWg$+YvUz/QXRBu5H4aDRRkE2jElSafkb9WjgmpQM9pStoY";

    #[test]
    fn a_hash_the_server_made_is_checked_here() {
        assert!(pin_matches("482915", FROM_THE_SERVER).unwrap());
        assert!(!pin_matches("482916", FROM_THE_SERVER).unwrap());
        assert!(!pin_matches("", FROM_THE_SERVER).unwrap());
        assert!(pin_matches("482915", "not a hash").is_err());
    }
}
