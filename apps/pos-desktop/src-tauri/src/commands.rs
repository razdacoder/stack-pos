//! The typed commands the webview may call (spec 0001 rule 4). Args and results are generated contracts (spec 0002).

use std::sync::Arc;

use pos_types::ErrorBody;
use pos_types::tauri::{
    AppInfo, BrandingState, CommitOrderArgs, CommitOrderResult, CurrentStaffResult, FindPrintersResult, GetOrderArgs,
    ListOrdersArgs, ListOrdersResult, ListStaffResult, LogInArgs, LogOutResult, ModuleState, OpenDrawerForSaleArgs,
    OpenDrawerForSaleResult, OpenDrawerResult, PairTillArgs, PrintReceiptArgs, PrintReceiptResult,
    PrinterSettingsResult, ReceiptFacts, ReceiptFactsArgs, SavePrinterSettingsArgs, SavePrinterSettingsResult,
    SellableItemsResult, SetServerAddressArgs, SyncStatus, TakeOverOrderArgs, TestPrintArgs, TestPrintResult,
    TillOrder, TillOrderSummary, TillStaff,
};
use tauri::State;

use crate::store::{Store, StoreError};
use crate::till::{Signal, Slot, Till};

type Shared<'a> = State<'a, Arc<Till>>;

fn failed(error: &StoreError) -> ErrorBody {
    if !matches!(error, StoreError::Rule { .. }) {
        tracing::error!(%error, "a command failed");
    }
    error.to_body()
}

/// Reads something from the open store.
async fn read<R: Send + 'static>(
    till: &Till,
    job: impl FnOnce(&mut Store) -> Result<R, StoreError> + Send + 'static,
) -> Result<R, ErrorBody> {
    till.with_store(job).await.map_err(|error| failed(&error))
}

async fn status(till: &Till) -> Result<SyncStatus, ErrorBody> {
    till.status().await.map_err(|error| failed(&error))
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION").to_owned(),
        os: std::env::consts::OS.to_owned(),
        arch: std::env::consts::ARCH.to_owned(),
    }
}

/// The `business` and `module_settings` rows this till holds; the webview resolves which modules run (spec 0004).
/// Empty before the first download, so the till runs core only.
#[tauri::command]
pub async fn module_state(till: Shared<'_>) -> Result<ModuleState, ErrorBody> {
    till.with_slot(|slot| match slot {
        Slot::Open(store) => store.module_state(),
        _ => Ok(ModuleState {
            primary_module: None,
            branch_id: None,
            rows: Vec::new(),
        }),
    })
    .await
    .map_err(|error| failed(&error))
}

/// The business branding this till holds (spec 0005, AC-21). Absent before the first download.
#[tauri::command]
pub async fn branding_state(till: Shared<'_>) -> Result<BrandingState, ErrorBody> {
    till.with_slot(|slot| match slot {
        Slot::Open(store) => store.branding_state(),
        _ => Ok(BrandingState { branding: None }),
    })
    .await
    .map_err(|error| failed(&error))
}

#[tauri::command]
pub async fn pair_till(till: Shared<'_>, args: PairTillArgs) -> Result<SyncStatus, ErrorBody> {
    till.pair(&args.server_url, &args.code).await?;
    status(&till).await
}

#[tauri::command]
pub async fn sync_status(till: Shared<'_>) -> Result<SyncStatus, ErrorBody> {
    status(&till).await
}

#[tauri::command]
pub async fn sync_now(till: Shared<'_>) -> Result<SyncStatus, ErrorBody> {
    till.sync_now().await.map_err(|error| failed(&error))?;
    status(&till).await
}

#[tauri::command]
pub async fn set_server_address(till: Shared<'_>, args: SetServerAddressArgs) -> Result<SyncStatus, ErrorBody> {
    till.set_server_address(&args.server_url).await?;
    status(&till).await
}

#[tauri::command]
pub async fn reset_store(till: Shared<'_>) -> Result<SyncStatus, ErrorBody> {
    till.reset_store().await.map_err(|error| failed(&error))?;
    status(&till).await
}

#[tauri::command]
pub async fn commit_order(till: Shared<'_>, args: CommitOrderArgs) -> Result<CommitOrderResult, ErrorBody> {
    till.commit(args).await
}

#[tauri::command]
pub async fn take_over_order(till: Shared<'_>, args: TakeOverOrderArgs) -> Result<TillOrderSummary, ErrorBody> {
    till.take_over(&args).await
}

#[tauri::command]
pub async fn get_order(till: Shared<'_>, args: GetOrderArgs) -> Result<TillOrder, ErrorBody> {
    read(&till, move |store| store.get_order(args.order_id)).await
}

#[tauri::command]
pub async fn list_orders(till: Shared<'_>, args: ListOrdersArgs) -> Result<ListOrdersResult, ErrorBody> {
    read(&till, move |store| store.list_orders(&args)).await
}

#[tauri::command]
pub async fn sellable_items(till: Shared<'_>) -> Result<SellableItemsResult, ErrorBody> {
    read(&till, |store| store.sellable_items()).await
}

#[tauri::command]
pub async fn list_staff(till: Shared<'_>) -> Result<ListStaffResult, ErrorBody> {
    read(&till, |store| store.list_staff()).await
}

/// Checks a PIN and remembers whose it was. Until it is right, nothing can be sold (spec 0009, AC-17).
#[tauri::command]
pub async fn log_in(till: Shared<'_>, args: LogInArgs) -> Result<TillStaff, ErrorBody> {
    till.log_in(args.user_id, args.pin)
        .await
        .map_err(|error| failed(&error))
}

#[tauri::command]
pub async fn log_out(till: Shared<'_>) -> Result<LogOutResult, ErrorBody> {
    till.log_out().await.map_err(|error| failed(&error))?;
    Ok(LogOutResult::default())
}

#[tauri::command]
pub async fn current_staff(till: Shared<'_>) -> Result<CurrentStaffResult, ErrorBody> {
    till.with_slot(|slot| match slot {
        Slot::Open(store) => store.current_staff(),
        _ => Ok(None),
    })
    .await
    .map(|staff| CurrentStaffResult { staff })
    .map_err(|error| failed(&error))
}

/// How this till prints. Empty while no printer is set up (spec 0010).
#[tauri::command]
pub async fn printer_settings(till: Shared<'_>) -> Result<PrinterSettingsResult, ErrorBody> {
    till.with_slot(|slot| match slot {
        Slot::Open(store) => store.printer_settings(),
        _ => Ok(None),
    })
    .await
    .map(|settings| PrinterSettingsResult { settings })
    .map_err(|error| failed(&error))
}

#[tauri::command]
pub async fn save_printer_settings(
    till: Shared<'_>,
    args: SavePrinterSettingsArgs,
) -> Result<SavePrinterSettingsResult, ErrorBody> {
    let saved = till.save_printer_settings(args.settings).await;
    saved
        .map(|settings| SavePrinterSettingsResult { settings })
        .map_err(|error| failed(&error))
}

#[tauri::command]
pub async fn find_printers(till: Shared<'_>) -> Result<FindPrintersResult, ErrorBody> {
    till.find_printers().await.map_err(|error| failed(&error))
}

#[tauri::command]
pub async fn test_print(till: Shared<'_>, args: TestPrintArgs) -> Result<TestPrintResult, ErrorBody> {
    let printed = till.test_print(args.receipt, args.settings).await;
    printed
        .map(|outcome| TestPrintResult { outcome })
        .map_err(|error| failed(&error))
}

#[tauri::command]
pub async fn receipt_facts(till: Shared<'_>, args: ReceiptFactsArgs) -> Result<ReceiptFacts, ErrorBody> {
    till.receipt_facts(args.order_id).await.map_err(|error| failed(&error))
}

#[tauri::command]
pub async fn print_receipt(till: Shared<'_>, args: PrintReceiptArgs) -> Result<PrintReceiptResult, ErrorBody> {
    let printed = till.print_receipt(args.order_id, args.receipt).await;
    printed
        .map(|printed| PrintReceiptResult {
            outcome: printed.outcome,
            copy: printed.copy,
        })
        .map_err(|error| failed(&error))
}

#[tauri::command]
pub async fn open_drawer_for_sale(
    till: Shared<'_>,
    args: OpenDrawerForSaleArgs,
) -> Result<OpenDrawerForSaleResult, ErrorBody> {
    let opened = till.open_drawer_for_sale(args.order_id).await;
    opened
        .map(|opened| OpenDrawerForSaleResult { opened })
        .map_err(|error| failed(&error))
}

/// Opens the drawer without a sale, which leaves a record (spec 0010, AC-15).
#[tauri::command]
pub async fn open_drawer(till: Shared<'_>) -> Result<OpenDrawerResult, ErrorBody> {
    till.open_drawer().await.map_err(|error| failed(&error))?;
    Ok(OpenDrawerResult::default())
}

impl Till {
    /// Saves a change to an order, then lets the sync loop know. The save never waits for the network.
    pub async fn commit(&self, args: CommitOrderArgs) -> Result<CommitOrderResult, ErrorBody> {
        let saved = self
            .with_store(move |store| store.commit_order(&args))
            .await
            .map_err(|error| {
                if !matches!(error, StoreError::Rule { .. }) {
                    tracing::error!(%error, "an order was not saved");
                }
                error.to_commit_body()
            })?;
        self.push_wake.notify_one();
        self.signal(Signal::Orders);
        self.signal(Signal::SyncStatus);
        Ok(saved)
    }
}
