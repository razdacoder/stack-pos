use std::time::Duration;

const FIRST: Duration = Duration::from_secs(2);
const LONGEST: Duration = Duration::from_secs(60);
/// A server may ask for longer than we would wait, but never for so long that a till looks dead.
const LONGEST_ASKED: Duration = Duration::from_secs(15 * 60);

/// How long to wait after each failure in a row: 2 seconds, doubling to 60, with a random spread so a shop's tills
/// don't all come back at the same moment.
#[derive(Debug, Default)]
pub struct Backoff {
    failures: u32,
}

impl Backoff {
    /// Something worked: the next failure starts from 2 seconds again.
    pub fn reset(&mut self) {
        self.failures = 0;
    }

    /// The wait after one more failure. What the server asked for wins.
    pub fn next_delay(&mut self, retry_after: Option<Duration>) -> Duration {
        // A broken random source only costs the spread.
        self.delay(retry_after, getrandom::u32().unwrap_or(u32::MAX))
    }

    fn delay(&mut self, retry_after: Option<Duration>, random: u32) -> Duration {
        let full = FIRST
            .saturating_mul(1_u32.checked_shl(self.failures).unwrap_or(u32::MAX))
            .min(LONGEST);
        self.failures = self.failures.saturating_add(1);
        match retry_after {
            Some(asked) => asked.min(LONGEST_ASKED),
            // From three quarters of the wait to all of it.
            None => full.mul_f64(0.75 + 0.25 * f64::from(random) / f64::from(u32::MAX)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn doubles_up_to_a_minute_and_starts_over() {
        let mut backoff = Backoff::default();
        let waits: Vec<u64> = (0..7).map(|_| backoff.delay(None, u32::MAX).as_secs()).collect();
        assert_eq!(waits, [2, 4, 8, 16, 32, 60, 60]);
        for _ in 0..100 {
            assert!(backoff.next_delay(None) <= LONGEST);
        }
        backoff.reset();
        assert_eq!(backoff.delay(None, u32::MAX), FIRST);
        backoff.reset();
        assert_eq!(backoff.delay(None, 0), Duration::from_millis(1500));
    }

    #[test]
    fn the_servers_wish_wins() {
        let mut backoff = Backoff::default();
        assert_eq!(backoff.delay(Some(Duration::from_secs(7)), 0), Duration::from_secs(7));
        assert_eq!(backoff.delay(Some(Duration::from_secs(90_000)), 0), LONGEST_ASKED);
    }
}
