//! Where the store's key and the device token live: the system keychain, never a setting or a plain file.

use std::sync::Arc;

/// Encrypts `till.db`.
pub const DB_KEY: &str = "db-key";
/// Proves to the server which till this is.
pub const DEVICE_TOKEN: &str = "device-token";

#[cfg(all(feature = "test-keychain", not(debug_assertions)))]
compile_error!("the test-keychain feature keeps the till's keys in a plain file: it can never be in a release build");

/// The keychain can't be asked right now: locked, or its service is not running.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KeychainUnavailable(pub String);

/// Named secrets. `Ok(None)` means the keychain answered that there is no such entry.
pub trait Secrets: Send + Sync {
    fn get(&self, name: &str) -> Result<Option<String>, KeychainUnavailable>;
    fn set(&self, name: &str, value: &str) -> Result<(), KeychainUnavailable>;
    fn delete(&self, name: &str) -> Result<(), KeychainUnavailable>;
}

/// The keychain this build uses.
pub fn keychain(folder: &std::path::Path) -> Arc<dyn Secrets> {
    #[cfg(feature = "test-keychain")]
    return Arc::new(FileKeychain(folder.join("test-keychain.json")));
    #[cfg(not(feature = "test-keychain"))]
    {
        let _ = folder;
        Arc::new(SystemKeychain)
    }
}

/// The keychain of the operating system.
#[cfg_attr(feature = "test-keychain", allow(dead_code))]
struct SystemKeychain;

#[cfg_attr(feature = "test-keychain", allow(dead_code))]
const SERVICE: &str = "com.stackpos.till";

#[cfg_attr(feature = "test-keychain", allow(dead_code))]
impl SystemKeychain {
    fn entry(name: &str) -> Result<keyring::Entry, KeychainUnavailable> {
        keyring::Entry::new(SERVICE, name).map_err(unavailable)
    }
}

#[cfg_attr(feature = "test-keychain", allow(dead_code))]
fn unavailable(error: keyring::Error) -> KeychainUnavailable {
    // `BadEncoding` carries the secret's bytes, so only the kind of error is kept.
    KeychainUnavailable(match error {
        keyring::Error::NoStorageAccess(_) => "The system keychain is locked".to_owned(),
        keyring::Error::PlatformFailure(_) => "The system keychain did not answer".to_owned(),
        _ => "The system keychain can't be used".to_owned(),
    })
}

impl Secrets for SystemKeychain {
    fn get(&self, name: &str) -> Result<Option<String>, KeychainUnavailable> {
        match Self::entry(name)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(unavailable(error)),
        }
    }

    fn set(&self, name: &str, value: &str) -> Result<(), KeychainUnavailable> {
        Self::entry(name)?.set_password(value).map_err(unavailable)
    }

    fn delete(&self, name: &str) -> Result<(), KeychainUnavailable> {
        match Self::entry(name)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(unavailable(error)),
        }
    }
}

/// A plain file, for CI only.
#[cfg(feature = "test-keychain")]
struct FileKeychain(std::path::PathBuf);

#[cfg(feature = "test-keychain")]
impl FileKeychain {
    fn read(&self) -> Result<std::collections::BTreeMap<String, String>, KeychainUnavailable> {
        match std::fs::read(&self.0) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|error| KeychainUnavailable(error.to_string())),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(std::collections::BTreeMap::new()),
            Err(error) => Err(KeychainUnavailable(error.to_string())),
        }
    }

    fn write(&self, all: &std::collections::BTreeMap<String, String>) -> Result<(), KeychainUnavailable> {
        let bytes = serde_json::to_vec(all).map_err(|error| KeychainUnavailable(error.to_string()))?;
        std::fs::write(&self.0, bytes).map_err(|error| KeychainUnavailable(error.to_string()))
    }
}

#[cfg(feature = "test-keychain")]
impl Secrets for FileKeychain {
    fn get(&self, name: &str) -> Result<Option<String>, KeychainUnavailable> {
        Ok(self.read()?.remove(name))
    }

    fn set(&self, name: &str, value: &str) -> Result<(), KeychainUnavailable> {
        let mut all = self.read()?;
        all.insert(name.to_owned(), value.to_owned());
        self.write(&all)
    }

    fn delete(&self, name: &str) -> Result<(), KeychainUnavailable> {
        let mut all = self.read()?;
        all.remove(name);
        self.write(&all)
    }
}

/// Secrets in memory, for tests in this crate. Can play a keychain that does not answer.
#[cfg(test)]
#[derive(Default)]
pub struct MemorySecrets {
    pub entries: std::sync::Mutex<std::collections::HashMap<String, String>>,
    pub broken: std::sync::atomic::AtomicBool,
}

#[cfg(test)]
impl MemorySecrets {
    fn ready(&self) -> Result<(), KeychainUnavailable> {
        if self.broken.load(std::sync::atomic::Ordering::SeqCst) {
            Err(KeychainUnavailable("locked".to_owned()))
        } else {
            Ok(())
        }
    }
}

#[cfg(test)]
impl Secrets for MemorySecrets {
    fn get(&self, name: &str) -> Result<Option<String>, KeychainUnavailable> {
        self.ready()?;
        Ok(self.entries.lock().unwrap().get(name).cloned())
    }

    fn set(&self, name: &str, value: &str) -> Result<(), KeychainUnavailable> {
        self.ready()?;
        self.entries.lock().unwrap().insert(name.to_owned(), value.to_owned());
        Ok(())
    }

    fn delete(&self, name: &str) -> Result<(), KeychainUnavailable> {
        self.ready()?;
        self.entries.lock().unwrap().remove(name);
        Ok(())
    }
}
