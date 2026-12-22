//! Till core. The webview runs domain logic from `packages/core`; this side owns storage,
//! the outbox and hardware, reached only through typed commands (spec 0001 rule 4).
//! Command args and results are generated contracts from `pos-types` (spec 0002).

use pos_types::tauri::{AppInfo, ModuleState};

// Feature 9 (the till store) is the first caller of the module seam.
#[allow(dead_code)]
mod modules;

#[tauri::command]
fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_owned(),
        os: std::env::consts::OS.to_owned(),
        arch: std::env::consts::ARCH.to_owned(),
    }
}

/// The `business` and `module_settings` rows this till holds; the webview resolves which modules
/// run (spec 0004). Empty until feature 9 builds the till store, so the till runs core only.
#[tauri::command]
fn module_state() -> ModuleState {
    ModuleState {
        primary_module: None,
        branch_id: None,
        rows: Vec::new(),
    }
}

/// Registers the commands and records their names, so a test can compare them with the
/// contract list in `packages/core` (`pos_types::TAURI_COMMANDS`).
macro_rules! commands {
    ($($name:ident),* $(,)?) => {
        /// Every command registered with Tauri, by name (read by the contract test).
        #[cfg_attr(not(test), allow(dead_code))]
        const REGISTERED_COMMANDS: &[&str] = &[$(stringify!($name)),*];

        fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
            tauri::generate_handler![$($name),*]
        }
    };
}

commands!(app_info, module_state);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(handlers())
        .run(tauri::generate_context!())
        .expect("error while running the Stackpos till");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registered_commands_match_the_contracts() {
        let mut registered = REGISTERED_COMMANDS.to_vec();
        registered.sort_unstable();
        let mut contract = pos_types::TAURI_COMMANDS.to_vec();
        contract.sort_unstable();
        assert_eq!(
            registered, contract,
            "tauriCommands in packages/core and the Rust commands! list differ"
        );
    }
}
