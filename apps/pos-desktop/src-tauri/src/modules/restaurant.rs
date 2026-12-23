//! Restaurant till storage. Feature 9 adds the restaurant tables (spec 0003).

use super::TillModule;

/// The restaurant module's till side.
pub struct Restaurant;

impl TillModule for Restaurant {
    const KEY: &'static str = "restaurant";
}
