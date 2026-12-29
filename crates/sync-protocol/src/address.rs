use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use url::{Host, Url};

/// Why a server address can't be used.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AddressError {
    /// Not an address, or it holds more than a host and a port.
    Invalid,
    /// Plain HTTP to a machine outside this network.
    NeedsHttps,
}

impl std::fmt::Display for AddressError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            AddressError::Invalid => "This is not a server address",
            AddressError::NeedsHttps => "This address must start with https://",
        })
    }
}

impl std::error::Error for AddressError {}

/// The addresses to try, in order, for what someone typed (spec 0008, AC-3). With no scheme it is HTTPS, then plain
/// HTTP where that is allowed: private network addresses, localhost, `.local` names and single word host names.
pub fn server_addresses(typed: &str) -> Result<Vec<Url>, AddressError> {
    let typed = typed.trim();
    if typed.contains("://") {
        let url = parse(typed)?;
        return match url.scheme() {
            "https" => Ok(vec![url]),
            "http" if is_local(&url) => Ok(vec![url]),
            "http" => Err(AddressError::NeedsHttps),
            _ => Err(AddressError::Invalid),
        };
    }
    let mut addresses = vec![parse(&format!("https://{typed}"))?];
    // Parsed on its own: turning the https address into http would lose a typed `:443`.
    let plain = parse(&format!("http://{typed}"))?;
    if is_local(&plain) {
        addresses.push(plain);
    }
    Ok(addresses)
}

fn parse(text: &str) -> Result<Url, AddressError> {
    let url = Url::parse(text).map_err(|_| AddressError::Invalid)?;
    let only_host = url.username().is_empty()
        && url.password().is_none()
        && url.path() == "/"
        && url.query().is_none()
        && url.fragment().is_none();
    if url.host().is_some() && only_host {
        Ok(url)
    } else {
        Err(AddressError::Invalid)
    }
}

fn is_local(url: &Url) -> bool {
    match url.host() {
        Some(Host::Ipv4(ip)) => is_private_v4(ip),
        Some(Host::Ipv6(ip)) => is_private_v6(ip),
        Some(Host::Domain(name)) => {
            let name = name.trim_end_matches('.').to_ascii_lowercase();
            name == "localhost" || name.ends_with(".local") || (!name.is_empty() && !name.contains('.'))
        }
        None => false,
    }
}

/// Is this address on the shop's own network, or this computer?
pub fn is_local_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => is_private_v4(ip),
        IpAddr::V6(ip) => is_private_v6(ip),
    }
}

/// The host someone typed for a device on the shop's own network, such as a printer, as something to connect to.
/// `None` for anything else: a public address or name, or more than a host.
pub fn local_host(typed: &str) -> Option<String> {
    let typed = typed.trim();
    if let Ok(ip) = typed.trim_start_matches('[').trim_end_matches(']').parse::<IpAddr>() {
        return is_local_ip(ip).then(|| ip.to_string());
    }
    let url = parse(&format!("http://{typed}")).ok()?;
    let only_name = !typed.contains([':', '/', '?', '#', '@', '\\']) && is_local(&url);
    url.host_str().filter(|_| only_name).map(str::to_owned)
}

const fn is_private_v4(ip: Ipv4Addr) -> bool {
    ip.is_private() || ip.is_loopback() || ip.is_link_local()
}

fn is_private_v6(ip: Ipv6Addr) -> bool {
    match IpAddr::V6(ip).to_canonical() {
        IpAddr::V4(v4) => is_private_v4(v4),
        IpAddr::V6(v6) => v6.is_loopback() || v6.is_unique_local() || v6.is_unicast_link_local(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tried(typed: &str) -> Result<Vec<String>, AddressError> {
        server_addresses(typed).map(|urls| urls.into_iter().map(String::from).collect())
    }

    #[test]
    fn plain_http_only_on_the_local_network() {
        for local in [
            "http://192.168.1.20:3000",
            "http://10.0.0.5",
            "http://172.16.4.4",
            "http://127.0.0.1:3000",
            "http://169.254.1.1",
            "http://localhost:3000",
            "http://shop-server",
            "http://Till-Server.local:8080",
            "http://[::1]:3000",
            "http://[fd00::1]",
            "http://[fe80::1]",
            "http://[::ffff:192.168.1.4]",
        ] {
            assert_eq!(tried(local).map(|urls| urls.len()), Ok(1), "{local}");
        }
        for public in [
            "http://shop.example.com",
            "http://8.8.8.8",
            "http://172.32.0.1",
            "http://localhost.example.com",
            "http://evil.local.example.com",
            "http://[2001:db8::1]",
            "http://[::ffff:8.8.8.8]",
            // The same numbers in other clothes.
            "http://134744072",
            "http://0x8.8.8.8",
        ] {
            assert_eq!(tried(public), Err(AddressError::NeedsHttps), "{public}");
        }
    }

    #[test]
    fn a_device_is_only_found_on_the_local_network() {
        for (typed, host) in [
            (" 192.168.1.50 ", "192.168.1.50"),
            ("printer", "printer"),
            ("Back-2.local", "back-2.local"),
            ("fd00::1", "fd00::1"),
            ("[::1]", "::1"),
        ] {
            assert_eq!(local_host(typed).as_deref(), Some(host), "{typed}");
        }
        for refused in [
            "",
            "8.8.8.8",
            "0x8.8.8.8",
            "printer.example.com",
            "2001:db8::1",
            "192.168.1.50:80",
            "192.168.1.50:9100",
            "http://192.168.1.50",
            "192.168.1.50/x",
            "a b",
        ] {
            assert_eq!(local_host(refused), None, "{refused}");
        }
    }

    #[test]
    fn https_goes_anywhere() {
        assert_eq!(
            tried("https://shop.example.com"),
            Ok(vec!["https://shop.example.com/".to_owned()])
        );
    }

    #[test]
    fn no_scheme_tries_https_first() {
        assert_eq!(
            tried(" shop.example.com "),
            Ok(vec!["https://shop.example.com/".to_owned()])
        );
        assert_eq!(
            tried("192.168.1.20:3000"),
            Ok(vec![
                "https://192.168.1.20:3000/".to_owned(),
                "http://192.168.1.20:3000/".to_owned()
            ])
        );
        assert_eq!(
            tried("localhost:3000"),
            Ok(vec![
                "https://localhost:3000/".to_owned(),
                "http://localhost:3000/".to_owned()
            ])
        );
    }

    #[test]
    fn refuses_what_is_not_an_address() {
        for bad in [
            "",
            "   ",
            "ftp://shop.example.com",
            "https://user:pass@shop.example.com",
            "https://shop.example.com/api",
            "shop.example.com?x=1",
            "two words",
        ] {
            assert_eq!(tried(bad), Err(AddressError::Invalid), "{bad}");
        }
    }
}
