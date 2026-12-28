use std::time::{SystemTime, UNIX_EPOCH};

use chrono::{DateTime, Datelike, NaiveDateTime, TimeDelta, Timelike, Utc};

use crate::ValueError;

const FORMAT: &str = "%Y-%m-%dT%H:%M:%S%.3fZ";

/// An instant on the wire: RFC 3339 UTC with exactly 3 fraction digits and `Z`, e.g. `2026-12-21T10:15:30.123Z`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Serialize, serde::Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Timestamp(DateTime<Utc>);

impl Timestamp {
    /// The current instant, cut to whole milliseconds.
    pub fn now() -> Timestamp {
        let millis = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX));
        Timestamp(DateTime::from_timestamp_millis(millis).unwrap_or_default())
    }

    /// The instant as a chrono UTC date time.
    pub const fn as_datetime(&self) -> &DateTime<Utc> {
        &self.0
    }

    /// The instant this many seconds later, or this one when no date is that late.
    #[must_use]
    pub fn plus_seconds(self, seconds: u32) -> Timestamp {
        self.0
            .checked_add_signed(TimeDelta::seconds(i64::from(seconds)))
            .map_or(self, Timestamp)
    }

    /// Parses the exact wire format, rejecting offsets, other precisions, leap seconds and year 0000.
    pub fn parse(value: &str) -> Result<Timestamp, ValueError> {
        let invalid = || ValueError::InvalidTimestamp(value.to_owned());
        let naive = NaiveDateTime::parse_from_str(value, FORMAT).map_err(|_| invalid())?;
        if naive.nanosecond() >= 1_000_000_000 || naive.year() < 1 || naive.format(FORMAT).to_string() != value {
            return Err(invalid());
        }
        Ok(Timestamp(naive.and_utc()))
    }
}

impl TryFrom<String> for Timestamp {
    type Error = ValueError;
    fn try_from(value: String) -> Result<Self, Self::Error> {
        Timestamp::parse(&value)
    }
}

impl From<Timestamp> for String {
    fn from(ts: Timestamp) -> Self {
        ts.to_string()
    }
}

impl std::fmt::Display for Timestamp {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.0.format(FORMAT))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_exactly() {
        let s = "2026-12-21T10:15:30.123Z";
        assert_eq!(Timestamp::parse(s).unwrap().to_string(), s);
        let now = Timestamp::now();
        assert_eq!(Timestamp::parse(&now.to_string()), Ok(now));
    }

    #[test]
    fn adds_seconds() {
        let at = Timestamp::parse("2026-12-31T23:59:30.123Z").unwrap();
        assert_eq!(at.plus_seconds(60).to_string(), "2027-01-01T00:00:30.123Z");
    }

    #[test]
    fn rejects_other_shapes() {
        for bad in [
            "2026-12-21T10:15:30Z",
            "2026-12-21T10:15:30.1234Z",
            "2026-12-21T10:15:30.123+01:00",
            "2026-12-31T23:59:60.000Z",
            "2026-02-30T10:15:30.123Z",
            "0000-01-01T00:00:00.000Z",
            "2026-12-21 10:15:30.123Z",
        ] {
            assert!(Timestamp::parse(bad).is_err(), "{bad} should fail");
        }
    }
}
