//! The logo in black and white.

use image::imageops::FilterType;
use image::{GrayImage, ImageFormat, ImageReader, Limits, Luma, Rgba};
use std::io::Cursor;

use crate::picture::{Picture, as_i64};

const MAX_HEIGHT: u32 = 160;
const MAX_SIDE: u32 = 8192;

/// Decodes a logo, lays it on white and makes it fit. `None` when it is no picture we know.
fn fitted(bytes: &[u8], dots: u32) -> Option<GrayImage> {
    let format = image::guess_format(bytes).ok()?;
    if !matches!(format, ImageFormat::Png | ImageFormat::WebP) {
        return None;
    }
    let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SIDE);
    limits.max_image_height = Some(MAX_SIDE);
    reader.limits(limits);
    let picture = reader.decode().ok()?.into_rgba8();
    let gray = GrayImage::from_fn(picture.width(), picture.height(), |x, y| {
        let Rgba([red, green, blue, alpha]) = *picture.get_pixel(x, y);
        let light = (u32::from(red) * 299 + u32::from(green) * 587 + u32::from(blue) * 114) / 1000;
        let alpha = u32::from(alpha);
        Luma([u8::try_from((light * alpha + 255 * (255 - alpha)) / 255).unwrap_or(255)])
    });
    let (width, height) = gray.dimensions();
    if width == 0 || height == 0 {
        return None;
    }
    let (most_wide, most_high) = (dots * 6 / 10, MAX_HEIGHT);
    if width <= most_wide && height <= most_high {
        return Some(gray);
    }
    // Whichever side is further over decides.
    let (w, h) = if u64::from(width) * u64::from(most_high) >= u64::from(height) * u64::from(most_wide) {
        (most_wide, (height * most_wide / width).max(1))
    } else {
        ((width * most_high / height).max(1), most_high)
    };
    Some(image::imageops::resize(&gray, w, h, FilterType::Triangle))
}

/// Draws the logo in the middle, with dots standing in for its greys. False when there is none to draw.
pub fn draw(picture: &mut Picture, bytes: &[u8], dots: u32) -> bool {
    let Some(logo) = fitted(bytes, dots) else { return false };
    let (width, height) = (logo.width() as usize, logo.height() as usize);
    let left = (dots as usize - width) / 2;
    let top = picture.grow(height + 8);
    let mut light: Vec<i32> = logo.pixels().map(|pixel| i32::from(pixel.0[0])).collect();
    // Floyd and Steinberg: what a dot gets wrong is shared out among its neighbours.
    for y in 0..height {
        for x in 0..width {
            let was = light[y * width + x];
            let now = if was < 128 { 0 } else { 255 };
            if now == 0 {
                picture.ink(as_i64(left + x), as_i64(top + y));
            }
            let wrong = was - now;
            let mut share = |at: Option<usize>, row: usize, part: i32| {
                if let Some(column) = at.filter(|column| *column < width)
                    && row < height
                {
                    light[row * width + column] += wrong * part / 16;
                }
            };
            share(Some(x + 1), y, 7);
            share(x.checked_sub(1), y + 1, 3);
            share(Some(x), y + 1, 5);
            share(Some(x + 1), y + 1, 1);
        }
    }
    true
}
