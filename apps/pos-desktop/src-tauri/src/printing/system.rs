//! Printers installed in the operating system. They take our bytes as they are and tell us little back.

use pos_types::InstalledPrinter;

/// The system's printers. A trait, so a test can stand in for them.
pub trait SystemPrinters: Send + Sync {
    /// Every printer this computer knows. The error is for the log.
    fn list(&self) -> Result<Vec<InstalledPrinter>, String>;
    /// `false` when the system says the printer is paused, offline or not there.
    fn is_ready(&self, name: &str) -> bool;
    /// Hands the bytes to the printer without changing them.
    fn send(&self, name: &str, bytes: &[u8]) -> Result<(), String>;
}

/// What this computer has.
pub struct Installed;

#[cfg(windows)]
#[path = "system_windows.rs"]
mod imp;

#[cfg(not(windows))]
#[path = "system_cups.rs"]
mod imp;
