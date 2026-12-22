/// Declares an open enum: known unit variants plus `Other(String)`, which keeps an unknown value
/// (from a newer peer) and writes it back unchanged. `pos-types-codegen` emits these in `open.rs`.
#[macro_export]
macro_rules! open_enum {
    ($(#[$meta:meta])* $name:ident { $($variant:ident = $value:literal),+ $(,)? }) => {
        $(#[$meta])*
        #[derive(Debug, Clone, PartialEq, Eq, Hash)]
        pub enum $name {
            $($variant,)+
            /// A value this build does not know yet.
            Other(String),
        }

        impl $name {
            /// The wire value.
            pub fn as_str(&self) -> &str {
                match self {
                    $(Self::$variant => $value,)+
                    Self::Other(value) => value,
                }
            }
        }

        impl From<String> for $name {
            fn from(value: String) -> Self {
                match value.as_str() {
                    $($value => Self::$variant,)+
                    _ => Self::Other(value),
                }
            }
        }

        impl ::serde::Serialize for $name {
            fn serialize<S: ::serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                serializer.serialize_str(self.as_str())
            }
        }

        impl<'de> ::serde::Deserialize<'de> for $name {
            fn deserialize<D: ::serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
                <String as ::serde::Deserialize>::deserialize(deserializer).map(Self::from)
            }
        }
    };
}

#[cfg(test)]
mod tests {
    open_enum!(
        /// A test only open enum.
        Method { Cash = "cash", Card = "card" }
    );

    #[test]
    fn keeps_unknown_values() {
        let known: Method = serde_json::from_str("\"cash\"").unwrap();
        assert_eq!(known, Method::Cash);
        let unknown: Method = serde_json::from_str("\"future_method\"").unwrap();
        assert_eq!(unknown, Method::Other("future_method".to_owned()));
        assert_eq!(serde_json::to_string(&unknown).unwrap(), "\"future_method\"");
        assert!(serde_json::from_str::<Method>("3").is_err());
    }
}
