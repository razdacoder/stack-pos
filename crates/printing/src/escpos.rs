//! The ESC/POS commands we send, and what a printer's answers mean.

use crate::picture::Picture;

/// `ESC @`: forget what an earlier job set.
pub const RESET: &[u8] = &[0x1b, b'@'];
/// `GS V 66 0`: feed to the cutter and cut.
pub const CUT: &[u8] = &[0x1d, b'V', 66, 0];
/// `ESC d 4`: four lines, so the end can be torn off.
pub const FEED: &[u8] = &[0x1b, b'd', 4];
/// `DLE EOT 2`: is the cover open, is there an error? Answered at once, whatever else waits.
pub const ASK_STATE: &[u8] = &[0x10, 0x04, 2];
/// `DLE EOT 4`: is there paper? Answered at once.
pub const ASK_PAPER: &[u8] = &[0x10, 0x04, 4];
/// `GS r 1`: answered in its turn, so the answer proves that everything before it was printed.
pub const ASK_IN_TURN: &[u8] = &[0x1d, b'r', 1];
/// `DLE DC4` function 8: throw away what waits. Its numbers are fixed. A printer that lacks it ignores it.
pub const CLEAR: &[u8] = &[0x10, 0x14, 8, 1, 3, 20, 1, 6, 2, 8];

/// Which pin of the drawer port the drawer is on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pin {
    Two,
    Five,
}

/// Opens the drawer: 50 ms on, 500 ms off. Printed in its turn, like text.
pub fn pulse(pin: Pin) -> Vec<u8> {
    let pin = match pin {
        Pin::Two => 0,
        Pin::Five => 1,
    };
    [RESET, &[0x1b, b'p', pin, 25, 250]].concat()
}

/// Why a printer can't print.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trouble {
    NoPaper,
    CoverOpen,
    Error,
}

/// Is this byte an answer to `DLE EOT`? Some of its bits are fixed, so noise is told apart.
pub const fn is_live_answer(byte: u8) -> bool {
    byte & 0b1001_0011 == 0b0001_0010
}

/// Is this byte an answer to `GS r 1`?
pub const fn is_answer_in_turn(byte: u8) -> bool {
    byte & 0b1001_0000 == 0
}

/// What an answer to [`ASK_STATE`] reports.
pub const fn state_trouble(byte: u8) -> Option<Trouble> {
    // The cover first: an open one often reads as no paper too.
    if byte & 0x04 != 0 {
        Some(Trouble::CoverOpen)
    } else if byte & 0x20 != 0 {
        Some(Trouble::NoPaper)
    } else if byte & 0x40 != 0 {
        Some(Trouble::Error)
    } else {
        None
    }
}

/// What an answer to [`ASK_PAPER`] reports. Paper that is only running low is fine.
pub const fn paper_trouble(byte: u8) -> Option<Trouble> {
    if byte & 0x60 != 0 { Some(Trouble::NoPaper) } else { None }
}

/// Does an answer to [`ASK_IN_TURN`] say the paper is out?
pub const fn ran_out(byte: u8) -> bool {
    byte & 0x0c != 0
}

/// The tallest piece sent in one command, unless a drawing goes on without a white row.
const MAX_ROWS: usize = 1024;

/// Writes the picture as `GS v 0`, whole when it fits. A split falls on a white row, where it can't be seen.
pub(crate) fn picture(picture: &Picture, out: &mut Vec<u8>) {
    let stride = picture.stride();
    let rows: Vec<&[u8]> = picture.bits().chunks_exact(stride).collect();
    let mut rest = rows.as_slice();
    while !rest.is_empty() {
        let blank = |row: &&[u8]| row.iter().all(|byte| *byte == 0);
        let take = if rest.len() <= MAX_ROWS {
            rest.len()
        } else {
            let before = rest[..MAX_ROWS].iter().rposition(blank);
            let split = before.or_else(|| rest.iter().position(blank));
            split.map_or(rest.len(), |row| row + 1)
        };
        let (now, later) = rest.split_at(take);
        raster(now, stride, out);
        rest = later;
    }
}

fn raster(rows: &[&[u8]], stride: usize, out: &mut Vec<u8>) {
    let mut data: Vec<u8> = rows.concat();
    let height = |data: &[u8]| u16::try_from(data.len() / stride).unwrap_or(u16::MAX).to_le_bytes();
    // The size itself must not read as a live command either.
    if is_live(height(&data)[0], height(&data)[1]) {
        data.resize(data.len() + stride, 0);
    }
    make_safe(&mut data);
    let width = u16::try_from(stride).unwrap_or(u16::MAX).to_le_bytes();
    out.extend([0x1d, b'v', b'0', 0]);
    out.extend(width);
    out.extend(height(&data));
    out.extend(data);
}

/// The start of a command a printer obeys at once, also in the middle of a picture.
pub(crate) const fn is_live(first: u8, second: u8) -> bool {
    first == 0x10 && matches!(second, 0x04 | 0x05 | 0x14)
}

/// Adds one dot wherever two bytes of a picture would read as a live command, such as "open the drawer".
fn make_safe(data: &mut [u8]) {
    for at in 1..data.len() {
        if is_live(data[at - 1], data[at]) {
            data[at] |= 0x02;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_never_holds_a_live_command() {
        for second in [0x04, 0x05, 0x14] {
            let mut data = [0x10, second, 0x01, 0x10, second, 0x10, second];
            make_safe(&mut data);
            assert!(data.windows(2).all(|pair| !is_live(pair[0], pair[1])), "{data:x?}");
            assert_eq!(data[1].count_ones(), second.count_ones() + 1);
        }
    }

    #[test]
    fn answers_are_read() {
        assert!(is_live_answer(0x12) && !is_live_answer(0x00) && !is_live_answer(0xff));
        assert_eq!(state_trouble(0x12), None);
        assert_eq!(state_trouble(0x16), Some(Trouble::CoverOpen));
        assert_eq!(state_trouble(0x36), Some(Trouble::CoverOpen));
        assert_eq!(state_trouble(0x32), Some(Trouble::NoPaper));
        assert_eq!(state_trouble(0x52), Some(Trouble::Error));
        assert_eq!(paper_trouble(0x1e), None, "running low");
        assert_eq!(paper_trouble(0x72), Some(Trouble::NoPaper));
        assert!(ran_out(0x0c) && !ran_out(0x03));
    }

    #[test]
    fn a_long_picture_is_split_on_a_white_row() {
        let mut long = Picture::new(384);
        long.grow(2500);
        long.fill(0, 0, 8, 900);
        long.fill(0, 901, 8, 1000);
        long.fill(0, 1902, 8, 500);
        let mut out = Vec::new();
        picture(&long, &mut out);
        let mut heights = Vec::new();
        let mut rest = out.as_slice();
        while let [0x1d, b'v', b'0', 0, 48, 0, low, high, data @ ..] = rest {
            let rows = usize::from(u16::from_le_bytes([*low, *high]));
            heights.push(rows);
            rest = &data[rows * 48..];
        }
        assert_eq!((heights, rest.len()), (vec![901, 1001, 598], 0));
    }

    #[test]
    fn a_height_that_reads_as_a_command_gets_one_more_row() {
        // 1,040 rows is 0x0410.
        let mut solid = Picture::new(384);
        solid.grow(1040);
        solid.fill(0, 0, 8, 1040);
        let mut out = Vec::new();
        picture(&solid, &mut out);
        assert_eq!(out[6..8], [0x11, 0x04]);
    }
}
