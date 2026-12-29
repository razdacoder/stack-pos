//! A black and white picture that grows downwards, one bit per dot.

pub struct Picture {
    /// Bytes in a row: eight dots each, the first dot in the highest bit.
    stride: usize,
    bits: Vec<u8>,
}

impl Picture {
    /// An empty picture. `dots` is a multiple of eight.
    pub fn new(dots: u32) -> Picture {
        Picture {
            stride: dots as usize / 8,
            bits: Vec::new(),
        }
    }

    pub const fn stride(&self) -> usize {
        self.stride
    }

    pub fn rows(&self) -> usize {
        self.bits.len() / self.stride
    }

    pub fn bits(&self) -> &[u8] {
        &self.bits
    }

    /// Adds white rows at the bottom, and returns where they start.
    pub fn grow(&mut self, rows: usize) -> usize {
        let top = self.rows();
        self.bits.resize(self.bits.len() + rows * self.stride, 0);
        top
    }

    /// Blackens one dot. Outside the picture nothing happens.
    pub fn ink(&mut self, x: i64, y: i64) {
        let (Ok(x), Ok(y)) = (usize::try_from(x), usize::try_from(y)) else {
            return;
        };
        if x < self.stride * 8
            && let Some(byte) = self.bits.get_mut(y * self.stride + x / 8)
        {
            *byte |= 0x80 >> (x % 8);
        }
    }

    pub fn fill(&mut self, x: usize, y: usize, width: usize, height: usize) {
        for row in y..y + height {
            for column in x..x + width {
                self.ink(as_i64(column), as_i64(row));
            }
        }
    }
}

pub fn as_i64(n: usize) -> i64 {
    i64::try_from(n).unwrap_or(i64::MAX)
}
