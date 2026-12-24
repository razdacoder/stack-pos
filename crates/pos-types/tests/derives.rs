//! Generated types derive `PartialEq` through a typify patch, which compiles only because every
//! value object they hold implements it. These checks pin the traits each value object promises
//! (spec 0002, *Derives* rule), so dropping one fails here with a clear name.

use std::hash::Hash;

use pos_types::ids::{JobId, TillId};
use pos_types::sync::SyncEnvelope;
use pos_types::{
    BasisPoints, Currency, CurrencyCode, ErrorCode, JobType, Money, NonNegativeMoney, QuantityMilli, SafeCount,
    Timestamp,
};

fn ordered<T: PartialEq + Eq + Hash + Ord>() {}
fn hashed<T: PartialEq + Eq + Hash>() {}

pos_types::open_enum!(
    /// A local open enum, standing in for the ones `open.rs` will hold.
    Probe { Cash = "cash" }
);

#[test]
fn value_objects_keep_their_traits() {
    ordered::<Money>();
    ordered::<NonNegativeMoney>();
    ordered::<QuantityMilli>();
    ordered::<BasisPoints>();
    ordered::<SafeCount>();
    ordered::<TillId>();
    ordered::<JobId>();
    ordered::<Timestamp>();
    ordered::<CurrencyCode>();
    ordered::<ErrorCode>();
    ordered::<JobType>();
    hashed::<Currency>();
    hashed::<Probe>();
}

#[test]
fn sync_envelopes_compare_with_eq() {
    let parse = |json: &str| serde_json::from_str::<SyncEnvelope>(json).expect("valid envelope");
    let a = parse(
        r#"{ "protocolVersion": 1, "tillId": "01890a5d-ac96-774b-bcce-b302099a8057", "sentAt": "2026-12-21T10:15:30.123Z" }"#,
    );
    let b = parse(
        r#"{ "protocolVersion": 1, "tillId": "01890a5d-ac96-774b-bcce-b302099a8057", "sentAt": "2026-12-21T10:15:30.123Z" }"#,
    );
    let later = parse(
        r#"{ "protocolVersion": 1, "tillId": "01890a5d-ac96-774b-bcce-b302099a8057", "sentAt": "2026-12-21T10:15:31.000Z" }"#,
    );
    assert_eq!(a, b);
    assert_ne!(a, later);
}
