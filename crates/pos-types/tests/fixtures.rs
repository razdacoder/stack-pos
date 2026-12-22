//! Runs every shared fixture in packages/core/fixtures/contracts through serde (spec 0002, AC-7).
//! Vitest runs the same files through Zod, so both languages must agree on each one.

#[path = "support/generated_dispatch.rs"]
mod generated_dispatch;

use std::fs;
use std::path::{Path, PathBuf};

use generated_dispatch::{CONTRACT_IDS, roundtrip};

fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/core/fixtures/contracts")
}

fn cases(id: &str, kind: &str) -> Vec<(String, String)> {
    let dir = root().join(id).join(kind);
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut files: Vec<(String, String)> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|ext| ext == "json"))
        .map(|p| {
            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let text = fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()));
            (name, text)
        })
        .collect();
    files.sort();
    files
}

#[test]
fn fixture_folders_match_the_contracts() {
    let mut folders: Vec<String> = fs::read_dir(root())
        .expect("fixtures folder")
        .filter_map(Result::ok)
        .filter(|e| e.path().is_dir())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    folders.sort();
    let mut ids: Vec<&str> = CONTRACT_IDS.to_vec();
    ids.sort_unstable();
    assert_eq!(folders, ids, "fixture folders and generated contract ids differ");
}

#[test]
fn every_fixture_agrees() {
    let mut failures = Vec::new();
    for id in CONTRACT_IDS {
        if cases(id, "valid").is_empty() {
            failures.push(format!("{id}: no valid fixture"));
        }
        for (file, text) in cases(id, "valid") {
            let input: serde_json::Value = serde_json::from_str(&text).expect("fixture is JSON");
            match roundtrip(id, &text) {
                Ok(output) if output == input => {}
                Ok(output) => failures.push(format!("{id}/valid/{file}: round trip gave {output}")),
                Err(e) => failures.push(format!("{id}/valid/{file}: rejected: {e}")),
            }
        }
        for (file, text) in cases(id, "invalid") {
            if let Ok(output) = roundtrip(id, &text) {
                failures.push(format!("{id}/invalid/{file}: accepted as {output}"));
            }
        }
        for (file, text) in cases(id, "tolerated") {
            if let Err(e) = roundtrip(id, &text) {
                failures.push(format!("{id}/tolerated/{file}: rejected: {e}"));
            }
        }
    }
    assert!(failures.is_empty(), "fixture failures:\n{}", failures.join("\n"));
}
