//! Draws a receipt as a picture, with the bundled fonts only.

use cosmic_text::{
    Align, Attrs, Buffer, Color, Family, FontSystem, Metrics, Shaping, SwashCache, Weight, Wrap, fontdb,
};
use pos_types::tauri::ReceiptBlock;
use pos_types::{ReceiptAlign, ReceiptSize};

use crate::picture::{Picture, as_i64};
use crate::{Print, code128, logo};

const FAMILY: &str = "Noto Sans";
/// White above and below a text, for marks that reach out of their line.
const AIR: usize = 2;
/// The least white between the two texts of a pair.
const GAP: f32 = 12.0;
/// Dots per bar unit, and the height of the bars.
const BAR: usize = 2;
const BAR_HEIGHT: usize = 64;
/// The white a scanner needs beside the bars, in bar units.
const QUIET: usize = 10;

#[derive(Clone, Copy)]
struct Look {
    size: ReceiptSize,
    bold: bool,
}

pub struct Pen {
    fonts: FontSystem,
    glyphs: SwashCache,
}

impl Pen {
    pub fn new() -> Pen {
        let mut fonts = fontdb::Database::new();
        fonts.load_font_data(include_bytes!("../assets/NotoSans-Regular.ttf").to_vec());
        fonts.load_font_data(include_bytes!("../assets/NotoSans-Bold.ttf").to_vec());
        Pen {
            fonts: FontSystem::new_with_locale_and_db("en".to_owned(), fonts),
            glyphs: SwashCache::new(),
        }
    }

    pub fn receipt(&mut self, print: &Print<'_>, dots: u32) -> Picture {
        let mut page = Page {
            pen: self,
            picture: Picture::new(dots),
            dots,
        };
        if print.copy {
            page.title(&print.document.copy_label);
        }
        for block in &print.document.blocks {
            page.block(block, print.logo);
        }
        page.picture
    }
}

struct Page<'a> {
    pen: &'a mut Pen,
    picture: Picture,
    dots: u32,
}

#[allow(
    clippy::cast_precision_loss,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss
)]
impl Page<'_> {
    fn width(&self) -> f32 {
        self.dots as f32
    }

    /// The height of the letters.
    const fn letters(&self, size: ReceiptSize) -> f32 {
        match (size, self.dots < 512) {
            (ReceiptSize::Normal, false) => 24.0,
            (ReceiptSize::Large, false) => 36.0,
            (ReceiptSize::Normal, true) => 22.0,
            (ReceiptSize::Large, true) => 32.0,
        }
    }

    fn block(&mut self, block: &ReceiptBlock, logo: Option<&[u8]>) {
        match block {
            ReceiptBlock::Logo { fallback } => {
                if !logo.is_some_and(|bytes| logo::draw(&mut self.picture, bytes, self.dots)) {
                    self.title(fallback);
                }
            }
            ReceiptBlock::Text {
                align,
                bold,
                size,
                text,
            } => {
                let look = Look {
                    size: *size,
                    bold: *bold,
                };
                let align = match align {
                    ReceiptAlign::Start => Align::Left,
                    ReceiptAlign::Center => Align::Center,
                };
                self.text(text, look, align);
            }
            ReceiptBlock::Pair { bold, end, size, start } => {
                let look = Look {
                    size: *size,
                    bold: *bold,
                };
                self.pair(start, end, look);
            }
            ReceiptBlock::Rule => {
                let top = self.picture.grow(14);
                self.picture.fill(0, top + 6, self.dots as usize, 2);
            }
            ReceiptBlock::Barcode { value } => self.barcode(value),
            ReceiptBlock::Edges => {
                let top = self.picture.grow(40);
                self.picture.fill(0, top + 4, 3, 32);
                self.picture.fill(self.dots as usize - 3, top + 4, 3, 32);
            }
        }
    }

    fn title(&mut self, text: &str) {
        let look = Look {
            size: ReceiptSize::Large,
            bold: true,
        };
        self.text(text, look, Align::Center);
    }

    fn shape(&mut self, text: &str, look: Look, align: Align, width: Option<f32>) -> Buffer {
        let letters = self.letters(look.size);
        let fonts = &mut self.pen.fonts;
        let mut buffer = Buffer::new(fonts, Metrics::new(letters, letters * 1.25));
        // A word longer than the line is broken, so it never runs into an amount or off the paper.
        buffer.set_wrap(Wrap::WordOrGlyph);
        buffer.set_size(width, None);
        let weight = if look.bold { Weight::BOLD } else { Weight::NORMAL };
        let attrs = Attrs::new().family(Family::Name(FAMILY)).weight(weight);
        buffer.set_text(text, &attrs, Shaping::Advanced, Some(align));
        buffer.shape_until_scroll(fonts, false);
        buffer
    }

    /// How many rows a shaped text needs.
    fn rows(buffer: &Buffer) -> usize {
        let lines = buffer.layout_runs().count();
        (lines as f32 * buffer.metrics().line_height).ceil() as usize + 2 * AIR
    }

    fn ink(&mut self, buffer: &mut Buffer, left: i64, top: usize) {
        let picture = &mut self.picture;
        let top = as_i64(top + AIR);
        let black = Color::rgb(0, 0, 0);
        buffer.draw(&mut self.pen.fonts, &mut self.pen.glyphs, black, |x, y, _, _, color| {
            // At least half covered.
            if color.a() >= 128 {
                picture.ink(left + i64::from(x), top + i64::from(y));
            }
        });
    }

    fn text(&mut self, text: &str, look: Look, align: Align) {
        let mut buffer = self.shape(text, look, align, Some(self.width()));
        let top = self.picture.grow(Page::rows(&buffer));
        self.ink(&mut buffer, 0, top);
    }

    fn pair(&mut self, start: &str, end: &str, look: Look) {
        let measured = self.shape(end, look, Align::Left, None);
        let taken = measured.layout_runs().map(|run| run.line_w).fold(0.0, f32::max).ceil();
        let left_over = self.width() - taken - GAP;
        // Too little room beside it: one under the other.
        if left_over < self.width() / 4.0 {
            self.text(start, look, Align::Left);
            self.text(end, look, Align::Right);
            return;
        }
        let mut start = self.shape(start, look, Align::Left, Some(left_over));
        let mut end = measured;
        let top = self.picture.grow(Page::rows(&start).max(Page::rows(&end)));
        self.ink(&mut start, 0, top);
        self.ink(&mut end, i64::from(self.dots) - taken as i64, top);
    }

    fn barcode(&mut self, value: &str) {
        let widths = code128::widths(value).unwrap_or_default();
        let units: usize = widths.iter().sum();
        let dots = self.dots as usize;
        if units > 0 && (units + 2 * QUIET) * BAR <= dots {
            let top = self.picture.grow(BAR_HEIGHT + 16) + 12;
            let mut x = (dots - units * BAR) / 2;
            for (at, width) in widths.iter().enumerate() {
                if at % 2 == 0 {
                    self.picture.fill(x, top, width * BAR, BAR_HEIGHT);
                }
                x += width * BAR;
            }
        }
        let look = Look {
            size: ReceiptSize::Normal,
            bold: false,
        };
        self.text(value, look, Align::Center);
    }
}
