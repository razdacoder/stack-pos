//! How a till talks to its server (spec 0008, *The sync loop*): which addresses it accepts, the HTTP client, how
//! events are cut into batches, how long to wait after a failure, and reading the pull stream.
//! It holds no storage and knows nothing of Tauri, so all of it runs in a plain test.

mod address;
mod backoff;
mod batch;
mod client;
mod drift;
mod ndjson;

pub use address::{AddressError, is_local_ip, local_host, server_addresses};
pub use backoff::Backoff;
pub use batch::{MAX_BATCH_BYTES, MAX_BATCH_EVENTS, batch_len};
pub use client::{ApiClient, CallError, Logo, PULL_TIMEOUT, PullStream, REQUEST_TIMEOUT, Refusal};
pub use drift::clock_drift_ms;
pub use ndjson::LineSplitter;
pub use url::Url;

/// Error codes of the till routes the till acts on (`tillErrorCodes` in packages/core).
pub mod codes {
    /// The server does not know this device token.
    pub const TILL_UNKNOWN: &str = "till_unknown";
    /// This till was switched off.
    pub const TILL_REVOKED: &str = "till_revoked";
    /// The batch names a till this one never was, as far as the server knows.
    pub const TILL_MISMATCH: &str = "till_mismatch";
    /// The database was restored or replaced since the till's last pull.
    pub const EPOCH_CHANGED: &str = "epoch_changed";
    /// The till is on a newer protocol than the server.
    pub const SERVER_BEHIND: &str = "server_behind";
    /// The till is on a protocol the server no longer takes.
    pub const UPGRADE_REQUIRED: &str = "upgrade_required";
}
