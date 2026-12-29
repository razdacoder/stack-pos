//! Text mode: the printer draws the letters itself, so only plain ones are sent.

use pos_types::tauri::ReceiptBlock;
use pos_types::{ReceiptAlign, ReceiptSize};
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

use crate::{Print, code128};

const BOLD_ON: &[u8] = &[0x1b, b'E', 1];
const BOLD_OFF: &[u8] = &[0x1b, b'E', 0];
/// Twice as high and no wider, so the columns stay the same.
const LARGE_ON: &[u8] = &[0x1d, b'!', 1];
const LARGE_OFF: &[u8] = &[0x1d, b'!', 0];
const CENTER_ON: &[u8] = &[0x1b, b'a', 1];
const CENTER_OFF: &[u8] = &[0x1b, b'a', 0];
/// The least room worth wrapping a text in, beside an amount.
const NARROWEST: usize = 8;

/// How many letters fit on a line.
const fn columns(dots: u32) -> usize {
    dots as usize / 12
}

/// Writes the receipt as letters.
pub fn receipt(print: &Print<'_>, dots: u32, out: &mut Vec<u8>) {
    let mut page = Page {
        out,
        columns: columns(dots),
        dots,
    };
    if print.copy {
        page.title(&print.document.copy_label);
    }
    for block in &print.document.blocks {
        page.block(block);
    }
}

struct Page<'a> {
    out: &'a mut Vec<u8>,
    columns: usize,
    dots: u32,
}

impl Page<'_> {
    fn block(&mut self, block: &ReceiptBlock) {
        match block {
            ReceiptBlock::Logo { fallback } => self.title(fallback),
            ReceiptBlock::Text {
                align,
                bold,
                size,
                text,
            } => {
                let lines = wrap(text, self.columns);
                let centered = *align == ReceiptAlign::Center;
                self.lines(lines, centered, *size, *bold);
            }
            ReceiptBlock::Pair { bold, end, size, start } => {
                let lines = self.pair(start, end);
                self.lines(lines, false, *size, *bold);
            }
            ReceiptBlock::Rule => self.line(&"-".repeat(self.columns)),
            ReceiptBlock::Barcode { value } => self.barcode(value),
            ReceiptBlock::Edges => {
                let inside = " ".repeat(self.columns - 2);
                self.line(&format!("|{inside}|"));
            }
        }
    }

    fn title(&mut self, text: &str) {
        let lines = wrap(text, self.columns);
        self.lines(lines, true, ReceiptSize::Large, true);
    }

    fn line(&mut self, text: &str) {
        self.out.extend(text.as_bytes());
        self.out.push(b'\n');
    }

    fn lines(&mut self, lines: Vec<String>, centered: bool, size: ReceiptSize, bold: bool) {
        let large = size == ReceiptSize::Large;
        if large {
            self.out.extend(LARGE_ON);
        }
        if bold {
            self.out.extend(BOLD_ON);
        }
        for text in lines {
            let left = if centered { (self.columns - text.len()) / 2 } else { 0 };
            self.line(&format!("{}{text}", " ".repeat(left)));
        }
        if bold {
            self.out.extend(BOLD_OFF);
        }
        if large {
            self.out.extend(LARGE_OFF);
        }
    }

    fn pair(&self, start: &str, end: &str) -> Vec<String> {
        let end = plain(end).replace('\n', " ");
        let left_over = self.columns.saturating_sub(end.len() + 1);
        if left_over < NARROWEST {
            // One under the other.
            let mut lines = wrap(start, self.columns);
            lines.extend(
                wrap(&end, self.columns)
                    .into_iter()
                    .map(|line| format!("{line:>width$}", width = self.columns)),
            );
            return lines;
        }
        let mut lines = wrap(start, left_over);
        lines[0] = format!("{:<left_over$} {end}", lines[0]);
        lines
    }

    fn barcode(&mut self, value: &str) {
        let value = plain(value);
        let units: usize = code128::widths(&value).unwrap_or_default().iter().sum();
        if units == 0 || (units + 20) * 2 > self.dots as usize {
            let lines = wrap(&value, self.columns);
            self.lines(lines, true, ReceiptSize::Normal, false);
            return;
        }
        // Code set B, in which a brace is written twice.
        let data = format!("{{B{}", value.replace('{', "{{"));
        self.out.extend(CENTER_ON);
        // 64 dots high, 2 dots per bar unit, the number below.
        self.out.extend([0x1d, b'h', 64, 0x1d, b'w', 2, 0x1d, b'H', 2]);
        self.out
            .extend([0x1d, b'k', 73, u8::try_from(data.len()).unwrap_or(u8::MAX)]);
        self.out.extend(data.as_bytes());
        self.out.push(b'\n');
        self.out.extend(CENTER_OFF);
    }
}

/// The text in letters every printer has. What can't be written becomes `?`, control characters included: a product
/// name must never be able to send a command.
pub fn plain(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for letter in text.nfd().filter(|letter| !is_combining_mark(*letter)) {
        match letter {
            '\n' | ' '..='~' => out.push(letter),
            'Ɓ' => out.push('B'),
            'ɓ' => out.push('b'),
            'Ɗ' | 'Đ' => out.push('D'),
            'ɗ' | 'đ' => out.push('d'),
            'Ƙ' => out.push('K'),
            'ƙ' => out.push('k'),
            'Ƴ' => out.push('Y'),
            'ƴ' => out.push('y'),
            'Ɔ' | 'Ø' => out.push('O'),
            'ɔ' | 'ø' => out.push('o'),
            'Ɛ' => out.push('E'),
            'ɛ' => out.push('e'),
            'Ŋ' => out.push('N'),
            'ŋ' => out.push('n'),
            'Ł' => out.push('L'),
            'ł' => out.push('l'),
            'ß' => out.push_str("ss"),
            'Æ' => out.push_str("AE"),
            'æ' => out.push_str("ae"),
            'Œ' => out.push_str("OE"),
            'œ' => out.push_str("oe"),
            '‘' | '’' | 'ʼ' => out.push('\''),
            '“' | '”' => out.push('"'),
            '‐' | '‑' | '–' | '—' | '−' => out.push('-'),
            '…' => out.push_str("..."),
            // Marks for the direction of writing: nothing to see.
            '\u{200b}'..='\u{200f}' | '\u{2066}'..='\u{2069}' => {}
            space if space.is_whitespace() => out.push(' '),
            _ => out.push('?'),
        }
    }
    out
}

/// Breaks plain text into lines, between words where it can. Never empty.
fn wrap(text: &str, width: usize) -> Vec<String> {
    let mut lines = Vec::new();
    for paragraph in plain(text).split('\n') {
        let mut line = String::new();
        for word in paragraph.split_whitespace() {
            let mut word = word;
            if !line.is_empty() && line.len() + 1 + word.len() > width {
                lines.push(std::mem::take(&mut line));
            }
            while word.len() > width {
                let (now, later) = word.split_at(width);
                lines.push(now.to_owned());
                word = later;
            }
            if !line.is_empty() {
                line.push(' ');
            }
            line.push_str(word);
        }
        lines.push(line);
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_lose_their_marks() {
        assert_eq!(plain("Ṣọlá Ɗanladi Ƙasim"), "Sola Danladi Kasim");
        assert_eq!(plain("NGN\u{a0}12,500.00"), "NGN 12,500.00");
        assert_eq!(plain("₦ 茶"), "? ?");
        assert_eq!(plain("a\u{1b}p\u{0}b\tc"), "a?p?b c");
    }

    #[test]
    fn lines_break_between_words_and_long_words_in_the_middle() {
        assert_eq!(wrap("one two three", 8), ["one two", "three"]);
        assert_eq!(wrap("abcdefghij kl", 4), ["abcd", "efgh", "ij", "kl"]);
        assert_eq!(wrap("a\n\nb", 4), ["a", "", "b"]);
        assert_eq!(wrap("", 4), [""]);
    }
}
