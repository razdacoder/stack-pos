//! Starting, locking and losing the till's files, on a real disk with a real key.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use pos_types::ids::{BranchId, OrderId};
use pos_types::open::TillState;

use crate::store::secrets::{DB_KEY, DEVICE_TOKEN, MemorySecrets, Secrets};
use crate::store::testing::{Shop, paired_as};
use crate::store::{STORE_FILE, read_note};
use crate::till::{StartError, Till};

struct Folder(PathBuf);

impl Folder {
    fn new() -> Folder {
        Folder(std::env::temp_dir().join(format!("stackpos-till-{}", uuid::Uuid::now_v7())))
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn start(folder: &Folder, secrets: &Arc<MemorySecrets>) -> Result<Till, StartError> {
    let secrets: Arc<dyn Secrets> = Arc::clone(secrets) as _;
    Till::start(folder.0.clone(), secrets, "0.1.0", |_| {})
}

/// A till that is paired and has one unsent sale.
async fn selling(folder: &Folder, secrets: &Arc<MemorySecrets>) -> Till {
    let till = start(folder, secrets).unwrap();
    till.ensure_store().await.unwrap();
    secrets.set(DEVICE_TOKEN, "spt_x").unwrap();
    till.with_store(|store| {
        let branch = BranchId::new();
        store.become_till(&paired_as("T07", branch), "http://localhost:1/")?;
        let shop = Shop { branch, ..Shop::new() };
        store.act_as(shop.user);
        store.commit_order(&shop.sale(OrderId::new())).map(drop)
    })
    .await
    .unwrap();
    till
}

/// Starts again. The till before it has let go of the file once it is dropped.
fn again(folder: &Folder, secrets: &Arc<MemorySecrets>) -> Till {
    start(folder, secrets).unwrap()
}

#[tokio::test]
async fn a_sale_is_there_after_a_restart_and_the_file_is_encrypted() {
    let (folder, secrets) = (Folder::new(), Arc::default());
    drop(selling(&folder, &secrets).await);
    let till = again(&folder, &secrets);
    let status = till.status().await.unwrap();
    assert_eq!((status.state, status.unsent_sales.get()), (TillState::Active, 1));
    for file in [STORE_FILE.to_owned(), format!("{STORE_FILE}-wal")] {
        let bytes = std::fs::read(folder.0.join(file)).unwrap_or_default();
        for clear in ["SQLite format 3", "order.saved", "ring twice"] {
            assert!(
                !bytes.windows(clear.len()).any(|part| part == clear.as_bytes()),
                "{clear}"
            );
        }
    }
}

#[tokio::test]
async fn a_second_copy_does_not_start() {
    let (folder, secrets) = (Folder::new(), Arc::default());
    let _till = start(&folder, &secrets).unwrap();
    assert!(matches!(start(&folder, &secrets), Err(StartError::AlreadyRunning)));
}

#[tokio::test]
async fn a_lost_key_shows_what_was_unsent_and_keeps_the_file() {
    let (folder, secrets) = (Folder::new(), Arc::<MemorySecrets>::default());
    drop(selling(&folder, &secrets).await);
    secrets.delete(DB_KEY).unwrap();
    let till = again(&folder, &secrets);
    let status = till.status().await.unwrap();
    assert_eq!(status.state, TillState::StoreUnreadable);
    assert_eq!(
        (
            status.lost_till_code.as_deref(),
            status.lost_unsent_sales.map(|n| n.get())
        ),
        (Some("T07"), Some(1))
    );
    till.reset_store().await.unwrap();
    assert_eq!(till.status().await.unwrap().state, TillState::Unpaired);
    assert!(read_note(&folder.0).is_none());
    let kept = std::fs::read_dir(&folder.0).unwrap().any(|entry| {
        let name = entry.unwrap().file_name().into_string().unwrap();
        name.starts_with("till-unreadable-") && name.ends_with(".db")
    });
    assert!(kept);
    till.ensure_store().await.unwrap();
}

#[tokio::test]
async fn a_damaged_file_is_unreadable_but_a_locked_keychain_is_not() {
    let (folder, secrets) = (Folder::new(), Arc::<MemorySecrets>::default());
    drop(selling(&folder, &secrets).await);
    secrets.broken.store(true, Ordering::SeqCst);
    let till = again(&folder, &secrets);
    assert_eq!(till.status().await.unwrap().state, TillState::KeychainUnavailable);
    assert!(
        till.reset_store().await.is_err(),
        "nothing is lost, so nothing is put aside"
    );
    secrets.broken.store(false, Ordering::SeqCst);
    till.reopen().await.unwrap();
    assert_eq!(till.status().await.unwrap().state, TillState::Active);
    drop(till);

    let till = again(&folder, &secrets);
    drop(till);
    std::fs::write(folder.0.join(STORE_FILE), vec![7; 8192]).unwrap();
    let _ = std::fs::remove_file(folder.0.join(format!("{STORE_FILE}-wal")));
    let till = again(&folder, &secrets);
    assert_eq!(till.status().await.unwrap().state, TillState::StoreUnreadable);
}

#[tokio::test]
async fn a_switched_off_till_wipes_itself_once_everything_is_sent() {
    let (folder, secrets) = (Folder::new(), Arc::<MemorySecrets>::default());
    let till = selling(&folder, &secrets).await;
    till.with_store(|store| store.lock()).await.unwrap();
    assert!(till.wipe().await.is_err(), "a sale is still unsent");
    assert_eq!(till.status().await.unwrap().state, TillState::Locked);
    till.with_store(|store| {
        let batch = store.next_batch(&std::collections::BTreeSet::new())?.unwrap();
        let results: Vec<_> = batch
            .events
            .iter()
            .map(|event| serde_json::json!({ "eventId": event.id, "outcome": "applied" }))
            .collect();
        let answer = serde_json::json!({ "results": results, "orders": [], "epoch": "e",
            "serverTime": "2026-12-24T10:00:00.000Z" });
        store
            .confirm(&batch, &serde_json::from_value(answer).unwrap())
            .map(drop)
    })
    .await
    .unwrap();
    // The app stopped before it could wipe: the next start does.
    drop(till);
    let till = again(&folder, &secrets);
    assert_eq!(till.status().await.unwrap().state, TillState::Unpaired);
    assert!(!folder.0.join(STORE_FILE).exists());
    assert!(secrets.entries.lock().unwrap().is_empty());
}
