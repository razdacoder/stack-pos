//! Types shared across TypeScript and Rust (spec 0002).
//!
//! Zod schemas in `packages/core/src/contracts` are the source of truth. `generated.rs` comes from
//! them through `pos-types-codegen`; the value objects here are hand written and kept equal to their
//! Zod twins by the shared fixtures in `packages/core/fixtures/contracts`.

mod basis_points;
mod codes;
mod count;
mod currency;
mod generated;
pub mod ids;
mod money;
pub mod open;
#[macro_use]
mod open_enum;
mod quantity;
mod timestamp;
mod value_error;

pub use basis_points::BasisPoints;
pub use codes::{ErrorCode, JobType, WorkflowKey};
pub use count::SafeCount;
pub use currency::{Currency, CurrencyCode};
pub use generated::*;
pub use money::{MAX_SAFE_MINOR, Money, NonNegativeMoney};
pub use quantity::QuantityMilli;
pub use timestamp::Timestamp;
pub use value_error::ValueError;
