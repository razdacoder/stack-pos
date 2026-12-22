use serde::{Deserialize, Serialize};

use crate::ValueError;

/// ISO 4217 currency code, three uppercase letters (NGN).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct CurrencyCode([u8; 3]);

impl CurrencyCode {
    /// The code as text.
    pub fn as_str(&self) -> &str {
        // Only ASCII uppercase letters are ever stored.
        std::str::from_utf8(&self.0).unwrap_or("???")
    }
}

impl TryFrom<String> for CurrencyCode {
    type Error = ValueError;
    fn try_from(value: String) -> Result<Self, Self::Error> {
        match <[u8; 3]>::try_from(value.as_bytes()) {
            Ok(bytes) if bytes.iter().all(u8::is_ascii_uppercase) => Ok(CurrencyCode(bytes)),
            _ => Err(ValueError::InvalidCurrencyCode(value)),
        }
    }
}

impl From<CurrencyCode> for String {
    fn from(code: CurrencyCode) -> Self {
        code.as_str().to_owned()
    }
}

/// A deployment's currency: its code and how many minor unit digits it has (NGN: 2).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", try_from = "CurrencyWire")]
pub struct Currency {
    pub code: CurrencyCode,
    pub minor_unit_digits: u8,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CurrencyWire {
    code: CurrencyCode,
    minor_unit_digits: i64,
}

impl TryFrom<CurrencyWire> for Currency {
    type Error = ValueError;
    fn try_from(wire: CurrencyWire) -> Result<Self, Self::Error> {
        match u8::try_from(wire.minor_unit_digits) {
            Ok(digits) if digits <= 4 => Ok(Currency {
                code: wire.code,
                minor_unit_digits: digits,
            }),
            _ => Err(ValueError::InvalidMinorUnitDigits(wire.minor_unit_digits)),
        }
    }
}
