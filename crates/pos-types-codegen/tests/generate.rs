//! Self tests for the codegen on an inline schema (spec 0002): open enums, tagged unions,
//! replacements, and `PartialEq` on every generated type.

use pos_types_codegen::{generate, missing_partial_eq};
use proc_macro2::TokenStream;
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
                    "status": { "title": "EventStatus", "type": "string", "enum": ["open", "closed"] },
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
                "required": ["amount", "method", "status", "body"]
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

fn with_module(key: &str) -> serde_json::Value {
    let mut doc = document();
    doc["definitions"]["SampleNote"] = json!({
        "type": "object", "x-boundary": "common", "x-module": key,
        "properties": { "text": { "type": "string" } }, "required": ["text"]
    });
    doc
}

#[test]
fn places_module_contracts_under_modules_key() {
    // covers: spec 0004 AC-17
    let out = generate(&with_module("sample")).expect("generates");
    assert!(out.generated.contains("pub mod modules {"));
    assert!(out.generated.contains("pub mod sample {"));
    assert!(out.generated.contains("pub use crate::SampleNote as SampleNote;"));
    assert!(out.dispatch.contains("\"SampleNote\" => rt::<"));
}

#[test]
fn writes_no_modules_namespace_without_module_contracts() {
    let out = generate(&document()).expect("generates");
    assert!(!out.generated.contains("pub mod modules"));
}

#[test]
fn rejects_an_invalid_module_key() {
    for bad in ["Sample", "s", "9lives", "has-dash"] {
        let err = generate(&with_module(bad)).expect_err(bad);
        assert!(err.contains("invalid x-module"), "{err}");
    }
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

fn tokens(source: &str) -> TokenStream {
    source.parse().expect("valid tokens")
}

#[test]
fn every_generated_type_derives_partial_eq() {
    let out = generate(&document()).expect("generates");
    let body = out.generated.split_once("pub mod tauri").expect("modules").1;
    assert!(missing_partial_eq(&tokens(body)).is_ok());
    for name in ["Event", "EventStatus", "EventBody"] {
        let item = body
            .split(&format!(" {name} "))
            .next()
            .and_then(|before| before.rsplit("derive").next())
            .expect("a derive before the item");
        assert!(item.contains("PartialEq"), "{name} lacks PartialEq");
    }
    // the open enum is a replacement, so typify never writes it
    assert!(!out.generated.contains("pub enum Method"));
}

#[test]
fn rejects_a_title_that_is_not_pascal_case() {
    let mut doc = document();
    doc["definitions"]["Event"]["properties"]["status"]["title"] = json!("event status");
    let err = generate(&doc).unwrap_err();
    assert!(err.contains("not PascalCase") && err.contains("event status"), "{err}");
}

#[test]
fn guard_accepts_partial_eq_by_name_or_path() {
    assert!(missing_partial_eq(&tokens("#[derive(Clone, PartialEq)] pub struct A;")).is_ok());
    assert!(missing_partial_eq(&tokens("#[derive(::core::cmp::PartialEq, Debug)] pub enum B { X }")).is_ok());
    assert!(missing_partial_eq(&tokens("pub mod m { #[derive(PartialEq)] pub struct C; }")).is_ok());
}

#[test]
fn guard_names_a_type_without_partial_eq() {
    let err = missing_partial_eq(&tokens(
        "#[derive(PartialEq)] pub struct Fine; #[derive(Clone, Debug)] pub struct Missing { a: u8 }",
    ))
    .unwrap_err();
    assert!(err.contains("Missing") && !err.contains("Fine"), "{err}");
}

#[test]
fn guard_ignores_partial_eq_in_doc_text() {
    let err = missing_partial_eq(&tokens("#[doc = \"PartialEq\"] #[derive(Clone)] pub struct Doc;")).unwrap_err();
    assert!(err.contains("Doc"), "{err}");
}

#[test]
fn guard_fails_when_it_finds_no_derive() {
    assert!(
        missing_partial_eq(&tokens("pub struct Bare;"))
            .unwrap_err()
            .contains("no #[derive")
    );
}
