//! `till-note.json` beside the store: what to tell a cashier when the store itself can't be read. Not encrypted, so it
//! holds the till code and a count and nothing else.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TillNote {
    pub till_code: String,
    pub unsent_count: i64,
    pub updated_at: String,
}

fn path(folder: &Path) -> PathBuf {
    folder.join("till-note.json")
}

/// The last note, if there is a readable one.
pub fn read_note(folder: &Path) -> Option<TillNote> {
    serde_json::from_slice(&fs::read(path(folder)).ok()?).ok()
}

/// Replaces the note in one step, so a crash leaves the old one or the new one.
pub fn write_note(folder: &Path, note: &TillNote) -> io::Result<()> {
    let next = folder.join("till-note.json.new");
    fs::write(&next, serde_json::to_vec(note)?)?;
    fs::rename(next, path(folder))
}

pub fn remove_note(folder: &Path) -> io::Result<()> {
    match fs::remove_file(path(folder)) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
        _ => Ok(()),
    }
}
