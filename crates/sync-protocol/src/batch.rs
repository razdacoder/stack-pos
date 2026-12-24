/// The most events one push may carry (`MAX_PUSH_EVENTS` in packages/core).
pub const MAX_BATCH_EVENTS: usize = 100;
/// The size a push is kept under, unless its first event alone is bigger.
pub const MAX_BATCH_BYTES: usize = 1024 * 1024;

/// How many of the waiting events go into the next push, given each one's size in bytes, oldest first.
/// At least one goes, so a big event is never stuck behind the limit.
pub fn batch_len(sizes: impl IntoIterator<Item = usize>) -> usize {
    let mut bytes = 0_usize;
    let mut count = 0;
    for size in sizes.into_iter().take(MAX_BATCH_EVENTS) {
        bytes = bytes.saturating_add(size);
        if count > 0 && bytes > MAX_BATCH_BYTES {
            break;
        }
        count += 1;
    }
    count
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stops_at_the_count_or_the_size() {
        assert_eq!(batch_len([]), 0);
        assert_eq!(batch_len([10; 40]), 40);
        assert_eq!(batch_len([10; 400]), MAX_BATCH_EVENTS);
        assert_eq!(batch_len([MAX_BATCH_BYTES / 2; 5]), 2);
        assert_eq!(batch_len([MAX_BATCH_BYTES * 3, 1]), 1);
        assert_eq!(batch_len([1, MAX_BATCH_BYTES * 3]), 1);
    }
}
