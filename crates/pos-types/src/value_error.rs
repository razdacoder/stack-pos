/// A value object rejected its input. Raised at the serde edge, so a bad value never travels further.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum ValueError {
    #[error("money must be a safe integer of minor units, got {0}")]
    MoneyOutOfRange(i128),
    #[error("money must not be negative, got {0}")]
    MoneyNegative(i64),
    #[error("invalid {kind}: `{value}` is not a lowercase hyphenated UUIDv7")]
    InvalidId { kind: &'static str, value: String },
    #[error("invalid timestamp `{0}`: expected YYYY-MM-DDTHH:MM:SS.sssZ")]
    InvalidTimestamp(String),
    #[error("invalid currency code `{0}`: expected three uppercase letters")]
    InvalidCurrencyCode(String),
    #[error("minor unit digits must be 0 to 4, got {0}")]
    InvalidMinorUnitDigits(i64),
    #[error("invalid code `{0}`: expected lowercase snake_case")]
    InvalidCode(String),
    #[error("quantity must be a safe integer of thousandths, got {0}")]
    QuantityOutOfRange(i64),
    #[error("quantity must not be zero")]
    QuantityZero,
    #[error("basis points must be 0 to 10000, got {0}")]
    BasisPointsOutOfRange(i64),
    #[error("a count must be a safe integer of 0 or more, got {0}")]
    CountOutOfRange(i64),
}
