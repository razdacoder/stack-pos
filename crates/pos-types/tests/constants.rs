//! The generated constants and types come from the one emitted schema (spec 0002, AC-12, AC-15).

#[allow(dead_code)] // only CONTRACT_IDS is used here
#[path = "support/generated_dispatch.rs"]
mod generated_dispatch;

use std::path::Path;

use pos_types::sync::SyncEnvelope;
use pos_types::{PROTOCOL_VERSION, TAURI_COMMANDS};

fn schema() -> serde_json::Value {
    let path =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../packages/contracts-schema/generated/contracts.schema.json");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap()
}

#[test]
fn protocol_version_matches_the_schema() {
    // covers: AC-15
    assert_eq!(schema()["x-protocol-version"].as_u64(), Some(PROTOCOL_VERSION));
}

#[test]
fn tauri_commands_match_the_schema() {
    // covers: AC-12
    let schema = schema();
    let listed: Vec<&str> = schema["x-tauri-commands"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();
    assert_eq!(listed, TAURI_COMMANDS);
}

#[test]
fn every_schema_definition_has_a_dispatch_arm() {
    // covers: AC-7
    let schema = schema();
    let ids: Vec<&String> = schema["definitions"].as_object().unwrap().keys().collect();
    assert_eq!(ids, generated_dispatch::CONTRACT_IDS);
}

fn envelope(version: serde_json::Value) -> serde_json::Value {
    serde_json::json!({
        "protocolVersion": version,
        "tillId": "01890a5d-ac96-774b-bcce-b302099a8057",
        "sentAt": "2026-12-21T10:15:30.123Z",
    })
}

#[test]
fn sync_envelope_accepts_the_current_and_the_next_protocol_version() {
    // covers: AC-15 (an integer >= 1, never a literal, so a server can accept N and N-1)
    for version in [PROTOCOL_VERSION, PROTOCOL_VERSION + 1] {
        let parsed: SyncEnvelope = serde_json::from_value(envelope(version.into())).unwrap();
        assert_eq!(parsed.protocol_version.get(), version);
    }
}

#[test]
fn sync_envelope_rejects_protocol_zero_and_fractions() {
    // covers: AC-15, AC-4
    for bad in [serde_json::json!(0), serde_json::json!(1.5), serde_json::json!(-1)] {
        assert!(
            serde_json::from_value::<SyncEnvelope>(envelope(bad.clone())).is_err(),
            "{bad}"
        );
    }
}
