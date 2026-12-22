//! Retail till storage. Retail adds no tables of its own (spec 0003).

use super::TillModule;

/// The retail module's till side.
pub struct Retail;

impl TillModule for Retail {
    const KEY: &'static str = "retail";
}
