use std::borrow::Cow;

use crate::ValueError;

/// Is `value` lowercase snake_case (`^[a-z][a-z0-9_]*$`)? Const, so constants are checked at compile time.
const fn is_snake(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.is_empty() || !bytes[0].is_ascii_lowercase() {
        return false;
    }
    let mut i = 1;
    while i < bytes.len() {
        let b = bytes[i];
        if !(b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_') {
            return false;
        }
        i += 1;
    }
    true
}

macro_rules! define_code {
    ($(#[$meta:meta])* $name:ident) => {
        $(#[$meta])*
        #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Serialize, serde::Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(Cow<'static, str>);

        impl $name {
            /// A code known at compile time; a value that is not snake_case fails the build.
            pub const fn from_static(value: &'static str) -> Self {
                assert!(is_snake(value), "codes must be lowercase snake_case");
                Self(Cow::Borrowed(value))
            }

            /// The code as text.
            pub fn as_str(&self) -> &str {
                &self.0
            }
        }

        impl TryFrom<String> for $name {
            type Error = ValueError;
            fn try_from(value: String) -> Result<Self, Self::Error> {
                if is_snake(&value) { Ok(Self(Cow::Owned(value))) } else { Err(ValueError::InvalidCode(value)) }
            }
        }

        impl From<$name> for String {
            fn from(code: $name) -> Self {
                code.0.into_owned()
            }
        }

        impl std::fmt::Display for $name {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str(&self.0)
            }
        }
    };
}

define_code!(
    /// A machine readable error code, e.g. `invalid_job_header`.
    ErrorCode
);
define_code!(
    /// A worker job type, e.g. `sales_export`.
    JobType
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snake_codes() {
        const CODE: ErrorCode = ErrorCode::from_static("invalid_job_header");
        assert_eq!(CODE.as_str(), "invalid_job_header");
        assert!(JobType::try_from("Bad".to_owned()).is_err());
        assert!(JobType::try_from("9x".to_owned()).is_err());
        assert!(JobType::try_from(String::new()).is_err());
    }
}
