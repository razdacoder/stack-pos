//! Turns a receipt document into the bytes a thermal printer takes (spec 0010).
//!
//! The document holds finished text. This crate lays it out and draws it, and never works out or formats an amount. It
//! does no I/O and reads no clock, so the same document always gives the same bytes, here and in the worker.

mod code128;
mod draw;
pub mod escpos;
mod logo;
mod picture;
mod plain;
#[cfg(feature = "read-back")]
pub mod read_back;

use pos_types::tauri::{PrintMode, ReceiptDocument};

use draw::Pen;

/// What the printer is like.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Paper {
    /// Dots across: 576, 512 or 384.
    pub dots: u32,
    pub mode: PrintMode,
    pub cutter: bool,
}

/// One receipt to print.
#[derive(Debug, Clone, Copy)]
pub struct Print<'a> {
    pub document: &'a ReceiptDocument,
    /// Puts the document's copy label at the top.
    pub copy: bool,
    /// The logo as PNG or WebP. Anything else counts as no logo.
    pub logo: Option<&'a [u8]>,
}

/// The bytes of one receipt. A question to the printer fits between the two parts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrinterBytes {
    pub body: Vec<u8>,
    /// The cut, or the feed when there is no cutter.
    pub end: Vec<u8>,
}

/// Draws receipts. Holds the fonts, so keep one and use it again.
pub struct Press {
    pen: Pen,
}

impl Default for Press {
    fn default() -> Press {
        Press::new()
    }
}

impl Press {
    pub fn new() -> Press {
        Press { pen: Pen::new() }
    }

    /// The bytes that print this receipt on this paper.
    pub fn receipt(&mut self, print: &Print<'_>, paper: &Paper) -> PrinterBytes {
        let mut body = escpos::RESET.to_vec();
        match paper.mode {
            PrintMode::Picture => escpos::picture(&self.pen.receipt(print, paper.dots), &mut body),
            PrintMode::Text => plain::receipt(print, paper.dots, &mut body),
        }
        let end = if paper.cutter { escpos::CUT } else { escpos::FEED };
        PrinterBytes {
            body,
            end: end.to_vec(),
        }
    }
}
