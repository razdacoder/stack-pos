use serde::{Deserialize, Serialize};

use crate::{MAX_SAFE_MINOR, ValueError};

/// A count or counter: an integer from 0 to 2^53 − 1, so TypeScript holds the same number exactly.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "i64", into = "i64")]
pub struct SafeCount(i64);

impl SafeCount {
    /// None of it.
    pub const ZERO: SafeCount = SafeCount(0);

    /// Builds a count, failing when negative or above the safe integer range.
    pub fn new(value: i64) -> Result<SafeCount, ValueError> {
        if (0..=MAX_SAFE_MINOR).contains(&value) {
            Ok(SafeCount(value))
        } else {
            Err(ValueError::CountOutOfRange(value))
        }
    }

    /// The count as a plain integer.
    pub const fn get(self) -> i64 {
        self.0
    }
}

impl TryFrom<i64> for SafeCount {
    type Error = ValueError;
    fn try_from(value: i64) -> Result<Self, Self::Error> {
        SafeCount::new(value)
    }
}

impl From<SafeCount> for i64 {
    fn from(count: SafeCount) -> Self {
        count.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edges() {
        assert_eq!(SafeCount::new(0), Ok(SafeCount::ZERO));
        assert!(SafeCount::new(MAX_SAFE_MINOR).is_ok());
        assert!(SafeCount::new(-1).is_err());
        assert!(SafeCount::new(MAX_SAFE_MINOR + 1).is_err());
    }
}
