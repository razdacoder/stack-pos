//! Laundry till storage. Feature 9 adds the laundry tables (spec 0003).

use super::TillModule;

/// The laundry module's till side.
pub struct Laundry;

impl TillModule for Laundry {
    const KEY: &'static str = "laundry";
}
