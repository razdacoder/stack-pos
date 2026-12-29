//! Reads printer bytes back into what a printer would do with them. For tests only.

use crate::escpos::{self, Pin};

/// One thing a printer was told.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Seen {
    Reset,
    Picture(PrintedPicture),
    /// One line of letters, without the line end.
    Line(String),
    Bold(bool),
    Large(bool),
    Barcode(String),
    Pulse(Pin),
    Cut,
    Feed(u8),
    /// A question to answer: `DLE EOT` with its number.
    AskNow(u8),
    AskInTurn,
    Clear,
    /// A setting that changes nothing we test.
    Setting,
    /// A byte that starts no command we send.
    Unknown(u8),
}

/// A picture as it was sent, one bit per dot.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrintedPicture {
    pub dots: usize,
    pub rows: usize,
    pub bits: Vec<u8>,
    /// How often a real printer would have found a live command in the dots.
    pub live_commands: usize,
}

impl PrintedPicture {
    pub fn is_black(&self, x: usize, y: usize) -> bool {
        self.bits[y * self.dots / 8 + x / 8] & (0x80 >> (x % 8)) != 0
    }
}

/// The next command in `bytes` and its length, or `None` when more bytes have to come first.
pub fn next(bytes: &[u8]) -> Option<(Seen, usize)> {
    Some(match bytes {
        [] | [0x1b | 0x1d | 0x10] => return None,
        [0x10, 0x04, n, ..] => (Seen::AskNow(*n), 3),
        [0x10, 0x04] | [0x10, 0x14] => return None,
        [0x10, 0x14, ..] if bytes.starts_with(escpos::CLEAR) => (Seen::Clear, escpos::CLEAR.len()),
        [0x10, 0x14, ..] if escpos::CLEAR.starts_with(bytes) => return None,
        [0x1b, b'@', ..] => (Seen::Reset, 2),
        [0x1b, b'p', rest @ ..] => match rest {
            [pin, _, _, ..] => (Seen::Pulse(if *pin == 0 { Pin::Two } else { Pin::Five }), 5),
            _ => return None,
        },
        [0x1b, b'd', n, ..] => (Seen::Feed(*n), 3),
        [0x1b, b'E', n, ..] => (Seen::Bold(*n == 1), 3),
        [0x1b, b'a', _, ..] => (Seen::Setting, 3),
        [0x1d, b'!', n, ..] => (Seen::Large(*n == 1), 3),
        [0x1d, b'r', _, ..] => (Seen::AskInTurn, 3),
        [0x1d, b'h' | b'w' | b'H', _, ..] => (Seen::Setting, 3),
        [0x1b, b'd' | b'E' | b'a'] | [0x1d, b'!' | b'r' | b'h' | b'w' | b'H'] => return None,
        [0x1d, b'V', rest @ ..] => match rest {
            [_, _, ..] => (Seen::Cut, 4),
            _ => return None,
        },
        [0x1d, b'k', rest @ ..] => {
            let [73, length, data @ ..] = rest else { return None };
            let data = data.get(..usize::from(*length))?;
            let text = String::from_utf8_lossy(data).into_owned();
            (Seen::Barcode(text.trim_start_matches("{B").to_owned()), 4 + data.len())
        }
        [0x1d, b'v', rest @ ..] => {
            let [b'0', 0, wide, wider, high, higher, data @ ..] = rest else {
                return None;
            };
            let stride = usize::from(u16::from_le_bytes([*wide, *wider]));
            let rows = usize::from(u16::from_le_bytes([*high, *higher]));
            let bits = data.get(..stride * rows)?.to_vec();
            let live_commands = bits.windows(2).filter(|pair| escpos::is_live(pair[0], pair[1])).count();
            let length = 8 + bits.len();
            let picture = PrintedPicture {
                dots: stride * 8,
                rows,
                bits,
                live_commands,
            };
            (Seen::Picture(picture), length)
        }
        [b' '..=b'~' | b'\n', ..] => {
            let end = bytes.iter().position(|byte| *byte == b'\n')?;
            (Seen::Line(String::from_utf8_lossy(&bytes[..end]).into_owned()), end + 1)
        }
        [other, ..] => (Seen::Unknown(*other), 1),
    })
}

/// Everything in `bytes`. Panics when the last command is cut short.
pub fn read(mut bytes: &[u8]) -> Vec<Seen> {
    let mut seen = Vec::new();
    while !bytes.is_empty() {
        let (one, length) = next(bytes).expect("the last command is whole");
        seen.push(one);
        bytes = &bytes[length..];
    }
    seen
}
