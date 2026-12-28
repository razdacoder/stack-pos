//! Who is logged in, and how often each person's PIN was entered wrong in a row (spec 0009, *PIN login on the till*).

use pos_types::Timestamp;
use pos_types::ids::UserId;
use pos_types::tauri::{PinLockedDetails, PinWrongDetails, TillStaff};
use rusqlite::{OptionalExtension, params};

use super::{Store, StoreError};

/// This many wrong PINs in a row, and the person has to wait.
const FREE_TRIES: u32 = 5;

/// The person whose PIN was entered, with the hash it was checked against.
#[derive(Clone)]
pub struct LoggedIn {
    user_id: UserId,
    pin_hash: String,
}

/// A try that is counted already and still has to be checked.
pub struct PinTry {
    pub pin_hash: String,
    /// What a wrong PIN is answered with.
    pub refusal: StoreError,
}

/// How long to wait after this many wrong PINs in a row, in seconds.
const fn wait_after(failures: u32) -> Option<u32> {
    match failures {
        0..FREE_TRIES => None,
        FREE_TRIES => Some(60),
        6 => Some(5 * 60),
        _ => Some(15 * 60),
    }
}

fn unavailable() -> StoreError {
    StoreError::rule("staff_unavailable", "This person can't log in at this till any more")
}

fn locked(until: Timestamp) -> StoreError {
    StoreError::rule("pin_locked", "Too many wrong PINs. Wait before trying again")
        .with_details(PinLockedDetails { until })
}

pub(super) fn seller_mismatch() -> StoreError {
    StoreError::rule("seller_mismatch", "Someone else is logged in at this till")
}

impl Store {
    /// The person as the mirror has them now, if they may log in here, with their PIN hash.
    fn staff_with_hash(&self, user: UserId) -> Result<Option<(TillStaff, String)>, StoreError> {
        let Some(person) = self.list_staff()?.staff.into_iter().find(|one| one.user_id == user) else {
            return Ok(None);
        };
        let hash = self
            .conn
            .prepare_cached("SELECT pin_hash FROM users WHERE id = ?1")?
            .query_row([user.to_string()], |row| row.get(0))?;
        Ok(Some((person, hash)))
    }

    /// Counts a try, with the wait a wrong PIN would cause, before anything is checked: ending the app in the middle
    /// gains nothing.
    pub fn begin_pin_try(&mut self, user: UserId, now: Timestamp) -> Result<PinTry, StoreError> {
        let (_, pin_hash) = self.staff_with_hash(user)?.ok_or_else(unavailable)?;
        let id = user.to_string();
        let tx = self.conn.transaction()?;
        // Tries against an older PIN say nothing about this one.
        tx.execute(
            "DELETE FROM pin_attempts WHERE user_id = ?1 AND pin_hash <> ?2",
            [&id, &pin_hash],
        )?;
        let earlier: Option<(u32, Option<String>)> = tx
            .prepare_cached("SELECT failures, locked_until FROM pin_attempts WHERE user_id = ?1")?
            .query_row([&id], |row| Ok((row.get(0)?, row.get(1)?)))
            .optional()?;
        let failures = match earlier {
            None => 1,
            Some((failures, until)) => {
                if let (Some(until), Some(wait)) = (until, wait_after(failures)) {
                    let until = Timestamp::parse(&until)
                        .map_err(|_| StoreError::corrupt("the end of a PIN wait".to_owned()))?;
                    if until > now {
                        // After the clock was moved back, a wait is never longer than it was meant to be.
                        let until = until.min(now.plus_seconds(wait));
                        tx.execute(
                            "UPDATE pin_attempts SET locked_until = ?2 WHERE user_id = ?1",
                            [&id, &until.to_string()],
                        )?;
                        tx.commit()?;
                        return Err(locked(until));
                    }
                }
                failures.saturating_add(1)
            }
        };
        let until = wait_after(failures).map(|wait| now.plus_seconds(wait));
        tx.execute(
            "INSERT OR REPLACE INTO pin_attempts (user_id, failures, locked_until, pin_hash) VALUES (?1, ?2, ?3, ?4)",
            params![id, failures, until.map(|at| at.to_string()), pin_hash],
        )?;
        tx.commit()?;
        let left = std::num::NonZeroU64::new(u64::from(FREE_TRIES.saturating_sub(failures)));
        let refusal = match (until, left) {
            (Some(until), _) => locked(until),
            (None, Some(tries_left)) => {
                StoreError::rule("pin_wrong", "That PIN is not right").with_details(PinWrongDetails { tries_left })
            }
            (None, None) => StoreError::rule("pin_wrong", "That PIN is not right"),
        };
        Ok(PinTry { pin_hash, refusal })
    }

    /// Logs the person in after a right PIN, unless a pull removed them or changed their PIN during the check.
    pub fn finish_pin_try(&mut self, user: UserId, checked: &str) -> Result<TillStaff, StoreError> {
        let (person, pin_hash) = self
            .staff_with_hash(user)?
            .filter(|(_, hash)| hash == checked)
            .ok_or_else(unavailable)?;
        self.conn
            .execute("DELETE FROM pin_attempts WHERE user_id = ?1", [user.to_string()])?;
        self.logged_in = Some(LoggedIn {
            user_id: user,
            pin_hash,
        });
        Ok(person)
    }

    pub fn log_out(&mut self) {
        self.logged_in = None;
    }

    /// Who is logged in, as the mirror has them now.
    pub fn current_staff(&self) -> Result<Option<TillStaff>, StoreError> {
        let Some(user) = self.logged_in.as_ref().map(|one| one.user_id) else {
            return Ok(None);
        };
        Ok(self.staff_with_hash(user)?.map(|(person, _)| person))
    }

    /// The person who may change orders now.
    pub(super) fn seller(&self) -> Result<UserId, StoreError> {
        self.logged_in
            .as_ref()
            .map(|one| one.user_id)
            .ok_or_else(|| StoreError::rule("not_logged_in", "Nobody is logged in at this till"))
    }

    /// Refuses unless this is the person logged in.
    pub fn check_seller(&self, user: UserId) -> Result<(), StoreError> {
        if self.seller()? == user {
            Ok(())
        } else {
            Err(seller_mismatch())
        }
    }

    /// Logs out a person who can't log in here any more, or whose PIN changed. True when it did.
    pub(super) fn log_out_if_changed(&mut self) -> Result<bool, StoreError> {
        let Some(LoggedIn { user_id, pin_hash }) = self.logged_in.clone() else {
            return Ok(false);
        };
        let same = self
            .staff_with_hash(user_id)?
            .is_some_and(|(_, current)| current == pin_hash);
        if !same {
            self.log_out();
        }
        Ok(!same)
    }

    /// Logs someone in without a PIN.
    #[cfg(test)]
    pub fn act_as(&mut self, user: UserId) {
        self.logged_in = Some(LoggedIn {
            user_id: user,
            pin_hash: "secret-hash".to_owned(),
        });
    }
}
