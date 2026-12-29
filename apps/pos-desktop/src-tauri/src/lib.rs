//! Till core. The webview runs domain logic from `packages/core`; this side owns storage,
//! the outbox and hardware, reached only through typed commands (spec 0001 rule 4).
//! Command args and results are generated contracts from `pos-types` (spec 0002).

use std::sync::Arc;

use tauri::{Emitter, Manager};

mod commands;
mod login;
mod logs;
mod modules;
pub mod printing;
pub mod store;
pub mod sync;
pub mod till;
#[cfg(test)]
mod till_tests;

use till::{StartError, Till};

/// Registers the commands and records their names, so a test can compare them with the
/// contract list in `packages/core` (`pos_types::TAURI_COMMANDS`).
macro_rules! commands {
    ($($name:ident),* $(,)?) => {
        /// Every command registered with Tauri, by name (read by the contract test).
        #[cfg_attr(not(test), allow(dead_code))]
        const REGISTERED_COMMANDS: &[&str] = &[$(stringify!($name)),*];

        fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
            use commands::*;
            tauri::generate_handler![$($name),*]
        }
    };
}

commands!(
    app_info,
    module_state,
    branding_state,
    pair_till,
    sync_status,
    sync_now,
    set_server_address,
    reset_store,
    commit_order,
    take_over_order,
    get_order,
    list_orders,
    sellable_items,
    list_staff,
    log_in,
    log_out,
    current_staff,
    printer_settings,
    save_printer_settings,
    find_printers,
    test_print,
    receipt_facts,
    print_receipt,
    open_drawer_for_sale,
    open_drawer,
);

/// Opens the till's data, then starts syncing. A second copy of the app stops here.
fn start(app: &tauri::App) -> Result<(), StartError> {
    let folder = data_folder(app)?;
    logs::start(&folder);
    let handle = app.handle().clone();
    let secrets = store::secrets::keychain(&folder);
    let till = Till::start(folder, secrets, env!("CARGO_PKG_VERSION"), move |signal| {
        if let Err(error) = handle.emit(signal.name(), ()) {
            tracing::warn!(%error, "a screen could not be told of a change");
        }
    })?;
    let till = Arc::new(till);
    app.manage(Arc::clone(&till));
    tauri::async_runtime::spawn(sync::run(till));
    Ok(())
}

fn data_folder(app: &tauri::App) -> Result<std::path::PathBuf, StartError> {
    // A test run gets its own folder, so it never opens a real till.
    #[cfg(feature = "test-keychain")]
    if let Some(folder) = std::env::var_os("STACKPOS_TILL_DATA") {
        return Ok(folder.into());
    }
    app.path()
        .app_data_dir()
        .map_err(|error| StartError::Io(std::io::Error::other(error.to_string())))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(handlers())
        .setup(|app| {
            if let Err(error) = start(app) {
                tracing::error!(%error, "the till did not start");
                eprintln!("{error}");
                std::process::exit(1);
            }
            Ok(())
        })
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
