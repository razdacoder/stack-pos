use serde::{Deserialize, Serialize};

use crate::ValueError;

/// A rate or percentage in basis points (750 = 7.5%), from 0 to 10000.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default, Serialize, Deserialize)]
#[serde(try_from = "i64", into = "i64")]
pub struct BasisPoints(u16);

impl BasisPoints {
    /// 100%.
    pub const MAX: BasisPoints = BasisPoints(10_000);

    /// Builds basis points, failing outside 0 to 10000.
    pub fn new(bp: i64) -> Result<BasisPoints, ValueError> {
        match u16::try_from(bp) {
            Ok(value) if value <= 10_000 => Ok(BasisPoints(value)),
            _ => Err(ValueError::BasisPointsOutOfRange(bp)),
        }
    }

    /// The value in basis points.
    pub const fn bp(self) -> u16 {
        self.0
    }
}

impl TryFrom<i64> for BasisPoints {
    type Error = ValueError;
    fn try_from(bp: i64) -> Result<Self, Self::Error> {
        BasisPoints::new(bp)
    }
}

impl From<BasisPoints> for i64 {
    fn from(bp: BasisPoints) -> Self {
        i64::from(bp.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edges() {
        assert_eq!(BasisPoints::new(0).map(BasisPoints::bp), Ok(0));
        assert_eq!(BasisPoints::new(10_000), Ok(BasisPoints::MAX));
        assert!(BasisPoints::new(10_001).is_err());
        assert!(BasisPoints::new(-1).is_err());
    }
}
