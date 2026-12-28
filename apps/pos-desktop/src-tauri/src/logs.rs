//! The till's log: one JSON file a day in the data folder, two weeks kept. Never a payload, a token, a pairing code or
//! a note (spec 0008, *Security model*).

use std::path::Path;

use tracing_appender::rolling::{Builder, Rotation};
use tracing_subscriber::EnvFilter;

const DAYS_KEPT: usize = 14;

/// Starts writing the log. A till that can't write one still sells.
pub fn start(folder: &Path) {
    let logs = folder.join("logs");
    // The writer complains on the console about a folder that is not there yet.
    let _ = std::fs::create_dir_all(&logs);
    let file = Builder::new()
        .rotation(Rotation::DAILY)
        .filename_prefix("till")
        .filename_suffix("log")
        .max_log_files(DAYS_KEPT)
        .build(logs);
    // Other crates log addresses and headers at debug, so only warnings of theirs get in.
    let filter = EnvFilter::new("warn,pos_desktop_lib=info,sync_protocol=info");
    match file {
        Ok(file) => {
            let _ = tracing_subscriber::fmt()
                .json()
                .with_env_filter(filter)
                .with_writer(file)
                .try_init();
        }
        Err(error) => eprintln!("no log file: {error}"),
    }
}
