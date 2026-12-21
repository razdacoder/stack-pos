//! Env for the worker, validated on boot: a missing or bad value stops the process (spec 0001).

use std::net::{IpAddr, SocketAddr};

#[derive(Debug, Clone)]
pub struct Config {
    pub addr: SocketAddr,
    /// Shared secret Nest sends as `Authorization: Bearer <token>` on every job request.
    pub token: String,
    /// Concurrent job requests; extra ones get 503 so Nest retries with backoff.
    pub max_concurrency: usize,
}

impl Config {
    pub fn from_env() -> Result<Self, String> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Result<Self, String> {
        let mut errors = Vec::new();

        let token = get("WORKER_TOKEN").unwrap_or_default();
        if token.len() < 32 {
            errors.push("WORKER_TOKEN must be set and at least 32 characters".to_string());
        }

        let host: IpAddr = match get("WORKER_HOST").unwrap_or_else(|| "0.0.0.0".into()).parse() {
            Ok(host) => host,
            Err(_) => {
                errors.push("WORKER_HOST must be an IP address".into());
                IpAddr::from([0, 0, 0, 0])
            }
        };
        let port: u16 = match get("WORKER_PORT").unwrap_or_else(|| "8080".into()).parse() {
            Ok(port) => port,
            Err(_) => {
                errors.push("WORKER_PORT must be a port number".into());
                0
            }
        };
        let max_concurrency: usize = match get("WORKER_MAX_CONCURRENCY").unwrap_or_else(|| "4".into()).parse() {
            Ok(n) if n > 0 => n,
            _ => {
                errors.push("WORKER_MAX_CONCURRENCY must be a positive integer".into());
                1
            }
        };

        if errors.is_empty() {
            Ok(Self {
                addr: SocketAddr::new(host, port),
                token,
                max_concurrency,
            })
        } else {
            Err(errors.join("\n"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lookup<'a>(pairs: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<String> + 'a {
        move |key| pairs.iter().find(|(k, _)| *k == key).map(|(_, v)| v.to_string())
    }

    #[test]
    fn defaults_apply_with_a_valid_token() {
        let config = Config::from_lookup(lookup(&[("WORKER_TOKEN", &"t".repeat(32))])).unwrap();
        assert_eq!(config.addr.port(), 8080);
        assert_eq!(config.max_concurrency, 4);
    }

    #[test]
    fn short_token_is_rejected() {
        let error = Config::from_lookup(lookup(&[("WORKER_TOKEN", "short")])).unwrap_err();
        assert!(error.contains("WORKER_TOKEN"));
    }
}
