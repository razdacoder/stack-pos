//! UUIDv7 ID newtypes, one per aggregate, so one kind of ID can never stand in for another.
//!
//! ```compile_fail,E0308
//! fn takes_job(_: pos_types::ids::JobId) {}
//! takes_job(pos_types::ids::TillId::new());
//! ```
//!
//! ```compile_fail,E0308
//! fn takes_branch(_: pos_types::ids::BranchId) {}
//! takes_branch(pos_types::ids::TillId::new());
//! ```

use uuid::{Uuid, Variant};

use crate::ValueError;

/// Parses a lowercase, hyphenated UUIDv7 (version 7, RFC 4122 variant), rejecting every other spelling.
fn parse_id(value: &str, kind: &'static str) -> Result<Uuid, ValueError> {
    let invalid = || ValueError::InvalidId {
        kind,
        value: value.to_owned(),
    };
    let uuid = Uuid::parse_str(value).map_err(|_| invalid())?;
    let canonical = uuid.hyphenated().to_string() == value;
    if uuid.get_version_num() == 7 && uuid.get_variant() == Variant::RFC4122 && canonical {
        Ok(uuid)
    } else {
        Err(invalid())
    }
}

/// Declares a UUIDv7 ID newtype: lowercase hyphenated on the wire, checked on deserialize.
macro_rules! define_id {
    ($(#[$meta:meta])* $name:ident) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Serialize, serde::Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(Uuid);

        impl $name {
            /// Generates a new, time ordered ID.
            #[allow(clippy::new_without_default)]
            pub fn new() -> Self {
                Self(Uuid::now_v7())
            }

            /// The underlying UUID.
            pub const fn as_uuid(&self) -> &Uuid {
                &self.0
            }
        }

        impl TryFrom<String> for $name {
            type Error = ValueError;
            fn try_from(value: String) -> Result<Self, Self::Error> {
                parse_id(&value, stringify!($name)).map(Self)
            }
        }

        impl std::str::FromStr for $name {
            type Err = ValueError;
            fn from_str(value: &str) -> Result<Self, Self::Err> {
                parse_id(value, stringify!($name)).map(Self)
            }
        }

        impl From<$name> for String {
            fn from(id: $name) -> Self {
                id.0.hyphenated().to_string()
            }
        }

        impl std::fmt::Display for $name {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                self.0.hyphenated().fmt(f)
            }
        }
    };
}

define_id!(
    /// A paired till (desktop device).
    TillId
);
define_id!(
    /// A background job run by the worker.
    JobId
);

define_id!(
    /// A shop location of the business.
    BranchId
);
define_id!(
    /// A named set of staff permissions.
    RoleId
);
define_id!(
    /// A staff member who signs in to the dashboard or a till.
    UserId
);
define_id!(
    /// A catalog category (may nest).
    CategoryId
);
define_id!(
    /// A catalog product; its variants carry the prices.
    ProductId
);
define_id!(
    /// A sellable variant of a product (size, colour, or the default).
    VariantId
);
define_id!(
    /// A tax rate applied to products.
    TaxRateId
);
define_id!(
    /// A group of modifiers offered on a product.
    ModifierGroupId
);
define_id!(
    /// An option within a modifier group (extra cheese, starch).
    ModifierId
);
define_id!(
    /// A reusable discount definition.
    DiscountId
);
define_id!(
    /// A customer of the business.
    CustomerId
);
define_id!(
    /// A sale or return recorded at a till.
    OrderId
);
define_id!(
    /// One move of an order (its status history row), made by whoever makes the move.
    OrderStatusEventId
);
define_id!(
    /// One line of an order.
    OrderItemId
);
define_id!(
    /// Money in or out against an order (negative is a refund).
    PaymentId
);
define_id!(
    /// A configured payment method provider.
    PaymentProviderId
);
define_id!(
    /// A cashier's shift on one till.
    ShiftId
);
define_id!(
    /// Cash paid into or out of a till drawer during a shift.
    CashMovementId
);
define_id!(
    /// An event a till pushed through sync, keyed by the till.
    SyncEventId
);
define_id!(
    /// The business this deployment serves.
    BusinessId
);
define_id!(
    /// One module settings row (business wide or for one branch).
    ModuleSettingId
);
define_id!(
    /// A modifier chosen on an order line.
    OrderItemModifierId
);
define_id!(
    /// A tax applied to an order line.
    OrderItemTaxId
);
define_id!(
    /// A discount applied to an order or one of its lines.
    OrderDiscountId
);
define_id!(
    /// One opening of a cash drawer without a sale.
    DrawerOpeningId
);
define_id!(
    /// The thing a till event is about, whatever kind it is (its `entity` says which).
    EntityId
);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_ids_are_valid_v7() {
        let id = TillId::new();
        assert_eq!(id.to_string().parse::<TillId>(), Ok(id));
    }

    #[test]
    fn rejects_other_spellings() {
        let v7 = "01890a5d-ac96-774b-bcce-b302099a8057";
        assert!(v7.parse::<JobId>().is_ok());
        for bad in [
            "01890a5d-ac96-474b-bcce-b302099a8057",
            "01890A5D-AC96-774B-BCCE-B302099A8057",
            "01890a5dac96774bbcceb302099a8057",
            "{01890a5d-ac96-774b-bcce-b302099a8057}",
            "urn:uuid:01890a5d-ac96-774b-bcce-b302099a8057",
        ] {
            assert!(bad.parse::<JobId>().is_err(), "{bad} should fail");
        }
    }
}
