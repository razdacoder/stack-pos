use pos_types::Timestamp;

/// A slower round trip than this says too little about the server's clock.
const SLOWEST_ROUND_TRIP_MS: i64 = 10_000;

/// Till clock minus server clock, taking the middle of the send and receive times as the moment the server answered.
/// Nothing when the round trip was too slow, or the till's clock was set back meanwhile.
pub fn clock_drift_ms(sent: Timestamp, received: Timestamp, server: Timestamp) -> Option<i64> {
    let [sent, received, server] = [sent, received, server].map(|at| at.as_datetime().timestamp_millis());
    let round_trip = received - sent;
    (0..=SLOWEST_ROUND_TRIP_MS)
        .contains(&round_trip)
        .then_some(sent + round_trip / 2 - server)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> Timestamp {
        Timestamp::parse(text).unwrap()
    }

    #[test]
    fn measures_from_the_middle() {
        let sent = at("2026-12-24T10:00:00.000Z");
        let received = at("2026-12-24T10:00:02.000Z");
        assert_eq!(clock_drift_ms(sent, received, at("2026-12-24T10:00:01.000Z")), Some(0));
        assert_eq!(
            clock_drift_ms(sent, received, at("2026-12-24T09:50:01.000Z")),
            Some(600_000)
        );
        assert_eq!(
            clock_drift_ms(sent, received, at("2026-12-24T10:00:03.000Z")),
            Some(-2000)
        );
    }

    #[test]
    fn ignores_a_slow_or_impossible_round_trip() {
        let sent = at("2026-12-24T10:00:00.000Z");
        assert_eq!(clock_drift_ms(sent, at("2026-12-24T10:00:10.001Z"), sent), None);
        assert_eq!(clock_drift_ms(sent, at("2026-12-24T09:59:59.000Z"), sent), None);
    }
}
