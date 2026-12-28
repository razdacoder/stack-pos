/// Longer than any row we send; past it the stream is not ours.
const MAX_LINE_BYTES: usize = 16 * 1024 * 1024;

/// Cuts a byte stream into lines, whatever the pieces it arrives in.
#[derive(Debug, Default)]
pub struct LineSplitter {
    buffer: Vec<u8>,
    /// Where the next line starts.
    start: usize,
    /// How far we have already looked for its end.
    scanned: usize,
}

/// A line grew past every limit.
#[derive(Debug, PartialEq, Eq)]
pub struct LineTooLong;

impl LineSplitter {
    /// Adds what just arrived.
    pub fn push(&mut self, bytes: &[u8]) -> Result<(), LineTooLong> {
        self.buffer.drain(..self.start);
        self.scanned -= self.start;
        self.start = 0;
        self.buffer.extend_from_slice(bytes);
        if self.buffer.len() > MAX_LINE_BYTES + bytes.len() {
            return Err(LineTooLong);
        }
        Ok(())
    }

    /// The next whole line, without its line break. Empty lines are skipped.
    pub fn next_line(&mut self) -> Option<&[u8]> {
        loop {
            let Some(found) = self.buffer[self.scanned..].iter().position(|&b| b == b'\n') else {
                self.scanned = self.buffer.len();
                return None;
            };
            let (from, end) = (self.start, self.scanned + found);
            self.start = end + 1;
            self.scanned = self.start;
            if self.buffer[from..end].iter().any(|b| !b.is_ascii_whitespace()) {
                return Some(&self.buffer[from..end]);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines_of(pieces: &[&[u8]]) -> Vec<String> {
        let mut splitter = LineSplitter::default();
        let mut lines = Vec::new();
        for piece in pieces {
            splitter.push(piece).unwrap();
            while let Some(line) = splitter.next_line() {
                lines.push(String::from_utf8(line.to_vec()).unwrap());
            }
        }
        lines
    }

    #[test]
    fn the_same_lines_however_they_are_cut() {
        let text = "{\"a\":1}\n\n{\"b\":\"é\"}\r\n{\"c\":3}\n{\"cut";
        let whole = lines_of(&[text.as_bytes()]);
        assert_eq!(whole, ["{\"a\":1}", "{\"b\":\"é\"}\r", "{\"c\":3}"]);
        for size in 1..text.len() {
            let pieces: Vec<&[u8]> = text.as_bytes().chunks(size).collect();
            assert_eq!(lines_of(&pieces), whole, "pieces of {size}");
        }
    }

    #[test]
    fn a_line_without_end_is_refused() {
        let mut splitter = LineSplitter::default();
        let piece = vec![b'x'; 1024 * 1024];
        assert!((0..40).any(|_| splitter.push(&piece).is_err()));
    }
}
