//! covers: spec 0010 AC-2, AC-4, AC-5, AC-8, AC-14.
//!
//! The receipts come from core's own tests (`packages/core/fixtures/receipts`), so this checks the real documents.
//! After a wanted change of the drawing, run with `APPROVE=1` and look at the images before you commit them.

use std::io::Cursor;
use std::path::PathBuf;

use image::{GrayImage, ImageFormat, Luma, Rgba, RgbaImage};
use pos_types::tauri::{PrintMode, ReceiptDocument};
use printing::read_back::{PrintedPicture, Seen, read};
use printing::{Paper, Press, Print};

const WIDTHS: [u32; 3] = [576, 512, 384];

fn here(path: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(path)
}

fn document(name: &str, mode: &str) -> ReceiptDocument {
    let path = here(&format!("../../packages/core/fixtures/receipts/{name}.json"));
    let both: serde_json::Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
    serde_json::from_value(both[mode].clone()).unwrap()
}

fn bytes(document: &ReceiptDocument, paper: Paper, logo: Option<&[u8]>, copy: bool) -> Vec<u8> {
    let print = Print { document, copy, logo };
    let printed = Press::new().receipt(&print, &paper);
    [printed.body, printed.end].concat()
}

fn picture_paper(dots: u32) -> Paper {
    Paper {
        dots,
        mode: PrintMode::Picture,
        cutter: true,
    }
}

/// The pictures of one job, laid below each other.
fn drawn(bytes: &[u8]) -> PrintedPicture {
    let seen = read(bytes);
    assert_eq!(seen.first(), Some(&Seen::Reset));
    assert_eq!(seen.last(), Some(&Seen::Cut));
    let mut whole: Option<PrintedPicture> = None;
    for one in &seen[1..seen.len() - 1] {
        let Seen::Picture(part) = one else {
            panic!("only pictures between the start and the cut, not {one:?}")
        };
        assert_eq!(part.live_commands, 0);
        match &mut whole {
            None => whole = Some(part.clone()),
            Some(whole) => {
                whole.rows += part.rows;
                whole.bits.extend(&part.bits);
            }
        }
    }
    whole.expect("a picture")
}

fn as_image(picture: &PrintedPicture) -> GrayImage {
    GrayImage::from_fn(picture.dots as u32, picture.rows as u32, |x, y| {
        Luma([if picture.is_black(x as usize, y as usize) {
            0
        } else {
            255
        }])
    })
}

fn approve(name: &str, picture: &PrintedPicture) {
    let path = here(&format!("tests/approved/{name}.png"));
    let now = as_image(picture);
    if std::env::var_os("APPROVE").is_some() {
        now.save(&path).unwrap();
        return;
    }
    let approved = image::open(&path)
        .expect("an approved image; run with APPROVE=1 to make it")
        .into_luma8();
    assert_eq!(approved.dimensions(), now.dimensions(), "{name}: the size changed");
    let other = approved.pixels().zip(now.pixels()).filter(|(a, b)| a != b).count();
    assert_eq!(other, 0, "{name}: {other} dots differ");
}

/// A logo with colour, clear parts and grey, so every step of its drawing shows.
fn logo() -> Vec<u8> {
    let logo = RgbaImage::from_fn(300, 120, |x, y| {
        let (dx, dy) = (x as i32 - 60, y as i32 - 60);
        if dx * dx + dy * dy < 50 * 50 {
            Rgba([200, 30, 30, 255])
        } else if x > 130 && (20..100).contains(&y) {
            let grey = ((x - 130) * 255 / 170) as u8;
            Rgba([grey, grey, grey, 255])
        } else {
            Rgba([0, 0, 0, 0])
        }
    });
    let mut png = Cursor::new(Vec::new());
    logo.write_to(&mut png, ImageFormat::Png).unwrap();
    png.into_inner()
}

#[test]
fn pictures_match_the_approved_ones() {
    let logo = logo();
    for dots in WIDTHS {
        for (name, logo) in [
            ("full", Some(&logo[..])),
            ("long_name", None),
            ("test_print", Some(&logo[..])),
        ] {
            let picture = drawn(&bytes(&document(name, "picture"), picture_paper(dots), logo, false));
            assert_eq!(picture.dots, dots as usize);
            approve(&format!("{name}_{dots}"), &picture);
        }
    }
}

#[test]
fn the_test_print_marks_the_first_and_last_dot() {
    for dots in WIDTHS {
        let picture = drawn(&bytes(
            &document("test_print", "picture"),
            picture_paper(dots),
            None,
            false,
        ));
        let column = |x: usize| (0..picture.rows).filter(|&y| picture.is_black(x, y)).count();
        assert!(column(0) >= 24 && column(picture.dots - 1) >= 24, "{dots} dots");
    }
}

#[test]
fn a_copy_says_so_first_and_changes_nothing_else() {
    let document = document("full", "picture");
    let first = drawn(&bytes(&document, picture_paper(576), None, false));
    let copy = drawn(&bytes(&document, picture_paper(576), None, true));
    assert!(copy.rows > first.rows);
    let below = |picture: &PrintedPicture, rows: usize| picture.bits[picture.bits.len() - rows * 72..].to_vec();
    // The label takes the top. Below it the receipt is the same.
    assert_eq!(below(&copy, first.rows - 40), below(&first, first.rows - 40));
}

#[test]
fn a_broken_logo_counts_as_none() {
    let document = document("full", "picture");
    let none = bytes(&document, picture_paper(576), None, false);
    assert_eq!(
        bytes(&document, picture_paper(576), Some(b"not a picture"), false),
        none
    );
}

#[test]
fn a_picture_that_spells_a_command_is_defused() {
    // Black where the bits of 10 14 01 are, on the dots the logo is laid on.
    let pattern = [0x10_u8, 0x14, 0x01, 0x10, 0x04, 0x01, 0x10, 0x05];
    let logo = RgbaImage::from_fn(320, 32, |x, _| {
        let byte = pattern[(x as usize / 8) % pattern.len()];
        let black = byte & (0x80 >> (x % 8)) != 0;
        Rgba(if black { [0, 0, 0, 255] } else { [255, 255, 255, 255] })
    });
    let mut png = Cursor::new(Vec::new());
    logo.write_to(&mut png, ImageFormat::Png).unwrap();
    let sent = bytes(
        &document("full", "picture"),
        picture_paper(576),
        Some(&png.into_inner()),
        false,
    );
    // The test means something only when the pattern got through as such: 16 is 14 with the extra dot.
    assert!(
        sent.windows(3).any(|three| three == [0x10, 0x16, 0x01]),
        "the logo reached the paper"
    );
    drawn(&sent);
}

#[test]
fn text_mode_is_plain_letters_at_every_width() {
    for (dots, columns) in [(576, 48), (512, 42), (384, 32)] {
        for name in ["full", "long_name", "test_print"] {
            let paper = Paper {
                dots,
                mode: PrintMode::Text,
                cutter: false,
            };
            let seen = read(&bytes(&document(name, "text"), paper, Some(&logo()), true));
            assert!(matches!(seen.last(), Some(Seen::Feed(4))));
            let mut lines = Vec::new();
            for one in &seen {
                match one {
                    Seen::Line(line) => {
                        assert!(line.is_ascii() && line.len() <= columns, "{line:?} at {columns}");
                        lines.push(line.clone());
                    }
                    Seen::Barcode(value) => lines.push(format!("[barcode {value}]")),
                    Seen::Picture(_) | Seen::Unknown(_) => panic!("{one:?} in text mode"),
                    _ => {}
                }
            }
            let text = lines.join("\n") + "\n";
            let path = here(&format!("tests/approved/{name}_{columns}.txt"));
            if std::env::var_os("APPROVE").is_some() {
                std::fs::write(&path, &text).unwrap();
            }
            assert_eq!(
                std::fs::read_to_string(&path).expect("an approved text"),
                text,
                "{name}"
            );
        }
    }
}
