//! UUIDv7 ID newtypes, one per aggregate, so one kind of ID can never stand in for another.
//!
//! ```compile_fail,E0308
//! fn takes_job(_: pos_types::ids::JobId) {}
//! takes_job(pos_types::ids::TillId::new());
//! ```

use uuid::{Uuid, Variant};

use crate::ValueError;

/// Parses a lowercase, hyphenated UUIDv7 (version 7, RFC 4122 variant), rejecting every other spelling.
fn parse_id(value: &str, kind: &'static str) -> Result<Uuid, ValueError> {
    let invalid = || ValueError::InvalidId {
        kind,
        value: value.to_owned(),
    };
    let uuid = Uuid::parse_str(value).map_err(|_| invalid())?;
    let canonical = uuid.hyphenated().to_string() == value;
    if uuid.get_version_num() == 7 && uuid.get_variant() == Variant::RFC4122 && canonical {
        Ok(uuid)
    } else {
        Err(invalid())
    }
}

/// Declares a UUIDv7 ID newtype: lowercase hyphenated on the wire, checked on deserialize.
macro_rules! define_id {
    ($(#[$meta:meta])* $name:ident) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Serialize, serde::Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(Uuid);

        impl $name {
            /// Generates a new, time ordered ID.
            #[allow(clippy::new_without_default)]
            pub fn new() -> Self {
                Self(Uuid::now_v7())
            }

            /// The underlying UUID.
            pub const fn as_uuid(&self) -> &Uuid {
                &self.0
            }
        }

        impl TryFrom<String> for $name {
            type Error = ValueError;
            fn try_from(value: String) -> Result<Self, Self::Error> {
                parse_id(&value, stringify!($name)).map(Self)
            }
        }

        impl std::str::FromStr for $name {
            type Err = ValueError;
            fn from_str(value: &str) -> Result<Self, Self::Err> {
                parse_id(value, stringify!($name)).map(Self)
            }
        }

        impl From<$name> for String {
            fn from(id: $name) -> Self {
                id.0.hyphenated().to_string()
            }
        }

        impl std::fmt::Display for $name {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                self.0.hyphenated().fmt(f)
            }
        }
    };
}

define_id!(
    /// A paired till (desktop device).
    TillId
);
define_id!(
    /// A background job run by the worker.
    JobId
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_ids_are_valid_v7() {
        let id = TillId::new();
        assert_eq!(id.to_string().parse::<TillId>(), Ok(id));
    }

    #[test]
    fn rejects_other_spellings() {
        let v7 = "01890a5d-ac96-774b-bcce-b302099a8057";
        assert!(v7.parse::<JobId>().is_ok());
        for bad in [
            "01890a5d-ac96-474b-bcce-b302099a8057",
            "01890A5D-AC96-774B-BCCE-B302099A8057",
            "01890a5dac96774bbcceb302099a8057",
            "{01890a5d-ac96-774b-bcce-b302099a8057}",
            "urn:uuid:01890a5d-ac96-774b-bcce-b302099a8057",
        ] {
            assert!(bad.parse::<JobId>().is_err(), "{bad} should fail");
        }
    }
}
