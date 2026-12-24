use serde::{Deserialize, Serialize};

use crate::{MAX_SAFE_MINOR, ValueError};

/// A quantity in thousandths (1000 = one unit, 1234 = 1.234 kg). Never zero, always within ±(2^53 − 1).
/// Sale lines are positive, return lines negative.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "i64", into = "i64")]
pub struct QuantityMilli(i64);

impl QuantityMilli {
    /// One whole unit (1000 thousandths).
    pub const ONE: QuantityMilli = QuantityMilli(1000);

    /// Builds a quantity, failing when zero or outside the safe integer range.
    pub fn new(milli: i64) -> Result<QuantityMilli, ValueError> {
        if !(-MAX_SAFE_MINOR..=MAX_SAFE_MINOR).contains(&milli) {
            return Err(ValueError::QuantityOutOfRange(milli));
        }
        if milli == 0 {
            return Err(ValueError::QuantityZero);
        }
        Ok(QuantityMilli(milli))
    }

    /// The quantity in thousandths.
    pub const fn milli(self) -> i64 {
        self.0
    }
}

impl TryFrom<i64> for QuantityMilli {
    type Error = ValueError;
    fn try_from(milli: i64) -> Result<Self, Self::Error> {
        QuantityMilli::new(milli)
    }
}

impl From<QuantityMilli> for i64 {
    fn from(quantity: QuantityMilli) -> Self {
        quantity.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edges() {
        assert!(QuantityMilli::new(1).is_ok());
        assert!(QuantityMilli::new(-1500).is_ok());
        assert_eq!(QuantityMilli::new(0), Err(ValueError::QuantityZero));
        assert!(QuantityMilli::new(MAX_SAFE_MINOR + 1).is_err());
    }
}
