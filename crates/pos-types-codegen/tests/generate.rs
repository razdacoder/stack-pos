//! Self tests for the codegen on an inline schema (spec 0002): open enums, tagged unions, replacements.

use pos_types_codegen::generate;
use serde_json::json;

fn document() -> serde_json::Value {
    json!({
        "$schema": "http://json-schema.org/draft-07/schema#",
        "x-protocol-version": 3,
        "x-tauri-commands": ["app_info", "open_drawer"],
        "definitions": {
            "Money": { "type": "integer", "x-boundary": "value", "x-rust": "crate::Money" },
            "Method": {
                "anyOf": [{ "type": "string", "enum": ["cash", "payment_link"] }, { "type": "string" }],
                "x-boundary": "sync", "x-open-enum": true, "x-rust": "crate::open::Method"
            },
            "Event": {
                "type": "object",
                "x-boundary": "sync",
                "properties": {
                    "amount": { "$ref": "#/definitions/Money" },
                    "method": { "$ref": "#/definitions/Method" },
                    "body": {
                        "title": "EventBody",
                        "oneOf": [
                            { "title": "Paid", "type": "object", "required": ["type", "total"],
                              "properties": { "type": { "type": "string", "const": "paid" }, "total": { "$ref": "#/definitions/Money" } } },
                            { "title": "Voided", "type": "object", "required": ["type"],
                              "properties": { "type": { "type": "string", "const": "voided" } } }
                        ]
                    }
                },
                "required": ["amount", "method", "body"]
            }
        }
    })
}

#[test]
fn generates_open_enums_as_macro_calls() {
    let out = generate(&document()).expect("generates");
    assert!(out.open.contains("crate::open_enum!"));
    assert!(out.open.contains("Cash = \"cash\""));
    assert!(out.open.contains("PaymentLink = \"payment_link\""));
}

#[test]
fn uses_replacements_and_tagged_unions() {
    let out = generate(&document()).expect("generates");
    assert!(out.generated.contains("crate :: Money") || out.generated.contains("crate::Money"));
    assert!(out.generated.contains("crate :: open :: Method") || out.generated.contains("crate::open::Method"));
    assert!(out.generated.contains("tag = \"type\""));
    assert!(!out.generated.contains("pub struct Money"));
    assert!(out.generated.contains("pub const PROTOCOL_VERSION: u64 = 3;"));
    assert!(out.generated.contains("&[\"app_info\", \"open_drawer\"]"));
    assert!(out.generated.contains("pub mod sync {"));
}

#[test]
fn writes_a_dispatch_arm_per_contract() {
    let out = generate(&document()).expect("generates");
    for id in ["Money", "Method", "Event"] {
        assert!(
            out.dispatch.contains(&format!("\"{id}\" => rt::<")),
            "{id} missing from dispatch"
        );
    }
    assert!(out.dispatch.contains("pos_types::open::Method"));
}

#[test]
fn rejects_bad_documents() {
    let mut doc = document();
    doc["definitions"]["Money"]
        .as_object_mut()
        .expect("object")
        .remove("x-boundary");
    assert!(generate(&doc).unwrap_err().contains("x-boundary"));

    let mut doc = document();
    doc["definitions"]["Method"]["x-rust"] = json!("crate::Method");
    assert!(generate(&doc).unwrap_err().contains("open enum"));

    let mut doc = document();
    doc.as_object_mut().expect("object").remove("x-protocol-version");
    assert!(generate(&doc).is_err());
}
