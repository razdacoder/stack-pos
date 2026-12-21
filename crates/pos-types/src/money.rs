use serde::{Deserialize, Serialize};

use crate::ValueError;

/// The largest whole number JavaScript represents exactly (2^53 − 1). Money never leaves ±this range.
pub const MAX_SAFE_MINOR: i64 = 9_007_199_254_740_991;

fn check_range(minor: i128) -> Result<i64, ValueError> {
    if (-i128::from(MAX_SAFE_MINOR)..=i128::from(MAX_SAFE_MINOR)).contains(&minor) {
        // In range, so it fits an i64.
        i64::try_from(minor).map_err(|_| ValueError::MoneyOutOfRange(minor))
    } else {
        Err(ValueError::MoneyOutOfRange(minor))
    }
}

/// Money in integer minor units (kobo for NGN). Signed, always within ±(2^53 − 1) so JavaScript reads it exactly.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default, Serialize, Deserialize)]
#[serde(try_from = "i64", into = "i64")]
pub struct Money(i64);

impl Money {
    /// Zero.
    pub const ZERO: Money = Money(0);
    /// The largest amount, 2^53 − 1 minor units.
    pub const MAX: Money = Money(MAX_SAFE_MINOR);
    /// The smallest amount, −(2^53 − 1) minor units.
    pub const MIN: Money = Money(-MAX_SAFE_MINOR);

    /// Builds a Money from minor units, failing outside the safe range.
    pub fn new(minor: i64) -> Result<Money, ValueError> {
        check_range(i128::from(minor)).map(Money)
    }

    /// The amount in minor units.
    pub const fn minor(self) -> i64 {
        self.0
    }

    /// Adds two amounts, failing instead of leaving the safe integer range.
    pub fn checked_add(self, other: Money) -> Result<Money, ValueError> {
        check_range(i128::from(self.0) + i128::from(other.0)).map(Money)
    }

    /// Subtracts `other`, failing instead of leaving the safe integer range.
    pub fn checked_sub(self, other: Money) -> Result<Money, ValueError> {
        check_range(i128::from(self.0) - i128::from(other.0)).map(Money)
    }

    /// Negates the amount. The range is symmetric, so this only fails for a value built unsafely.
    pub fn checked_neg(self) -> Result<Money, ValueError> {
        check_range(-i128::from(self.0)).map(Money)
    }
}

impl TryFrom<i64> for Money {
    type Error = ValueError;
    fn try_from(minor: i64) -> Result<Self, Self::Error> {
        Money::new(minor)
    }
}

impl From<Money> for i64 {
    fn from(money: Money) -> Self {
        money.0
    }
}

/// Money that may not be negative (unit prices, tendered cash).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default, Serialize, Deserialize)]
#[serde(try_from = "i64", into = "i64")]
pub struct NonNegativeMoney(i64);

impl NonNegativeMoney {
    /// Builds a NonNegativeMoney, failing when negative or outside the safe range.
    pub fn new(minor: i64) -> Result<NonNegativeMoney, ValueError> {
        let minor = check_range(i128::from(minor))?;
        if minor < 0 {
            return Err(ValueError::MoneyNegative(minor));
        }
        Ok(NonNegativeMoney(minor))
    }

    /// The amount in minor units.
    pub const fn minor(self) -> i64 {
        self.0
    }
}

impl TryFrom<i64> for NonNegativeMoney {
    type Error = ValueError;
    fn try_from(minor: i64) -> Result<Self, Self::Error> {
        NonNegativeMoney::new(minor)
    }
}

impl From<NonNegativeMoney> for i64 {
    fn from(money: NonNegativeMoney) -> Self {
        money.0
    }
}

impl From<NonNegativeMoney> for Money {
    fn from(money: NonNegativeMoney) -> Self {
        Money(money.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn range_edges() {
        assert!(Money::new(MAX_SAFE_MINOR).is_ok());
        assert!(Money::new(-MAX_SAFE_MINOR).is_ok());
        assert!(Money::new(MAX_SAFE_MINOR + 1).is_err());
        assert!(Money::new(i64::MIN).is_err());
    }

    #[test]
    fn checked_arithmetic() {
        let one = Money::new(1).unwrap();
        assert!(Money::MAX.checked_add(one).is_err());
        assert!(Money::MIN.checked_sub(one).is_err());
        assert_eq!(Money::MIN.checked_neg().unwrap(), Money::MAX);
        assert_eq!(one.checked_add(one).unwrap().minor(), 2);
    }

    #[test]
    fn non_negative() {
        assert!(NonNegativeMoney::new(0).is_ok());
        assert_eq!(NonNegativeMoney::new(-1), Err(ValueError::MoneyNegative(-1)));
    }
}
