//! The running till: the store on its own thread, the keychain, and the state the screens show.

use std::fs::{self, File, TryLockError};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, PoisonError, mpsc};
use std::thread;

use pos_types::open::{SyncBlock, TillState};
use pos_types::tauri::{SyncStatus, TillIdentity};
use pos_types::{ErrorBody, SafeCount, Timestamp};
use tokio::sync::{Mutex, Notify, oneshot};

use crate::printing::{Installed, Printer, SystemPrinters, Waits};
use crate::store::secrets::{DB_KEY, DEVICE_TOKEN, KeychainUnavailable, Secrets};
use crate::store::{
    OpenError, STORE_FILE, Store, StoreError, TillNote, error_body, read_note, remove_note, write_note,
};

/// Something the screens show has changed. Sent after it is saved, with nothing in it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Signal {
    SyncStatus,
    Orders,
    Modules,
    Branding,
    /// Who can log in, or who is.
    Staff,
    Catalog,
}

impl Signal {
    /// The Tauri event name.
    pub const fn name(self) -> &'static str {
        match self {
            Signal::SyncStatus => "sync_status_changed",
            Signal::Orders => "orders_changed",
            Signal::Modules => "module_state_changed",
            Signal::Branding => "branding_changed",
            Signal::Staff => "staff_changed",
            Signal::Catalog => "catalog_changed",
        }
    }
}

/// What the store thread holds.
pub enum Slot {
    /// No store yet: this machine was never paired, or was wiped.
    Empty,
    Open(Box<Store>),
    /// The key is gone, or it does not fit the file.
    Unreadable,
    /// The keychain or the disk did not answer. Trying again may work.
    Unavailable(String),
}

impl Slot {
    /// The open store, or the error a command answers with.
    pub fn store(&mut self) -> Result<&mut Store, StoreError> {
        match self {
            Slot::Open(store) => Ok(store),
            Slot::Empty => Err(StoreError::rule("not_paired", "This till is not paired")),
            Slot::Unreadable => Err(StoreError::rule("store_unreadable", "The till's data can't be read")),
            Slot::Unavailable(reason) => Err(StoreError::rule("keychain_unavailable", reason.clone())),
        }
    }
}

type Job = Box<dyn FnOnce(&mut Slot) + Send>;

/// The way to the store's thread. Copies of it hold nothing open: once the till closes, they all lead nowhere.
#[derive(Clone)]
pub struct StoreLink {
    /// Empty only once the till closes.
    jobs: Arc<std::sync::Mutex<Option<mpsc::Sender<Job>>>>,
}

fn store_gone() -> StoreError {
    StoreError::Corrupt("the store thread stopped".to_owned())
}

impl StoreLink {
    fn send(&self, job: Job) -> Result<(), StoreError> {
        let jobs = self.jobs.lock().unwrap_or_else(PoisonError::into_inner);
        jobs.as_ref()
            .ok_or_else(store_gone)?
            .send(job)
            .map_err(|_| store_gone())
    }

    fn close(&self) {
        *self.jobs.lock().unwrap_or_else(PoisonError::into_inner) = None;
    }

    /// Runs `job` on the open store and waits for it. Only for a thread that may stand still.
    pub fn wait_for<R: Send + 'static>(
        &self,
        job: impl FnOnce(&mut Store) -> Result<R, StoreError> + Send + 'static,
    ) -> Result<R, StoreError> {
        let (answer, result) = mpsc::channel();
        self.send(Box::new(move |slot| {
            let _ = answer.send(slot.store().and_then(job));
        }))?;
        result.recv().map_err(|_| store_gone())?
    }
}

/// The running till, shared by the commands and the sync loop.
pub struct Till {
    folder: PathBuf,
    secrets: Arc<dyn Secrets>,
    app_version: String,
    store: StoreLink,
    store_thread: Option<thread::JoinHandle<()>>,
    pub(crate) printer: Printer,
    pub(crate) system_printers: Arc<dyn SystemPrinters>,
    online: AtomicBool,
    signal: Box<dyn Fn(Signal) + Send + Sync>,
    /// There is something to send.
    pub(crate) push_wake: Notify,
    /// There may be something to fetch.
    pub(crate) pull_wake: Notify,
    /// Someone asked for it now: don't sit out a wait.
    pub(crate) push_now: Notify,
    pub(crate) pull_now: Notify,
    /// Held while a pull runs, so two never overlap.
    pub(crate) pulling: Mutex<()>,
    pub(crate) pairing: Mutex<()>,
    /// Held while a PIN is checked, so tries are counted one by one.
    pub(crate) logging_in: Mutex<()>,
    /// Held for as long as the app runs.
    _lock: File,
}

/// Why the till could not start.
#[derive(Debug)]
pub enum StartError {
    /// Another copy of the app is running on this machine.
    AlreadyRunning,
    Io(io::Error),
}

impl std::fmt::Display for StartError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StartError::AlreadyRunning => f.write_str("Stackpos is already running on this computer"),
            StartError::Io(error) => write!(f, "The till can't use its data folder: {error}"),
        }
    }
}

impl std::error::Error for StartError {}

impl From<io::Error> for StartError {
    fn from(error: io::Error) -> Self {
        StartError::Io(error)
    }
}

impl Till {
    /// Takes the folder for this process and opens the store in it, if there is one.
    pub fn start(
        folder: PathBuf,
        secrets: Arc<dyn Secrets>,
        app_version: &str,
        signal: impl Fn(Signal) + Send + Sync + 'static,
    ) -> Result<Till, StartError> {
        Till::start_with(folder, secrets, app_version, signal, Arc::new(Installed), Waits::REAL)
    }

    /// The same, with the system's printers and the patience a test wants.
    pub fn start_with(
        folder: PathBuf,
        secrets: Arc<dyn Secrets>,
        app_version: &str,
        signal: impl Fn(Signal) + Send + Sync + 'static,
        system_printers: Arc<dyn SystemPrinters>,
        waits: Waits,
    ) -> Result<Till, StartError> {
        fs::create_dir_all(&folder)?;
        let lock = File::create(folder.join("till.lock"))?;
        lock.try_lock().map_err(|error| match error {
            TryLockError::WouldBlock => StartError::AlreadyRunning,
            TryLockError::Error(error) => StartError::Io(error),
        })?;
        let (jobs, inbox) = mpsc::channel::<Job>();
        let (place, keys, version) = (folder.clone(), Arc::clone(&secrets), app_version.to_owned());
        let store_thread = thread::Builder::new().name("till-store".to_owned()).spawn(move || {
            let mut slot = open_slot(&place, keys.as_ref(), &version);
            let mut noted = None;
            note_unsent(&place, &mut slot, &mut noted);
            for job in inbox {
                job(&mut slot);
                note_unsent(&place, &mut slot, &mut noted);
            }
        })?;
        let store = StoreLink {
            jobs: Arc::new(std::sync::Mutex::new(Some(jobs))),
        };
        let printer = Printer::start(store.clone(), Arc::clone(&system_printers), waits)?;
        Ok(Till {
            folder,
            secrets,
            app_version: app_version.to_owned(),
            store,
            store_thread: Some(store_thread),
            printer,
            system_printers,
            online: AtomicBool::new(false),
            signal: Box::new(signal),
            push_wake: Notify::new(),
            pull_wake: Notify::new(),
            push_now: Notify::new(),
            pull_now: Notify::new(),
            pulling: Mutex::new(()),
            pairing: Mutex::new(()),
            logging_in: Mutex::new(()),
            _lock: lock,
        })
    }

    pub fn app_version(&self) -> &str {
        &self.app_version
    }

    /// Runs `job` on the store thread.
    pub async fn with_slot<R: Send + 'static>(
        &self,
        job: impl FnOnce(&mut Slot) -> Result<R, StoreError> + Send + 'static,
    ) -> Result<R, StoreError> {
        let (answer, result) = oneshot::channel();
        self.store.send(Box::new(move |slot| {
            // Nobody listening means the caller gave up; the work is done either way.
            let _ = answer.send(job(slot));
        }))?;
        result.await.map_err(|_| store_gone())?
    }

    /// Runs `job` on the open store.
    pub async fn with_store<R: Send + 'static>(
        &self,
        job: impl FnOnce(&mut Store) -> Result<R, StoreError> + Send + 'static,
    ) -> Result<R, StoreError> {
        self.with_slot(move |slot| job(slot.store()?)).await
    }

    pub fn signal(&self, signal: Signal) {
        (self.signal)(signal);
    }

    /// Notes whether the last request got an answer from our API.
    pub(crate) fn set_online(&self, online: bool) {
        if self.online.swap(online, Ordering::Relaxed) != online {
            self.signal(Signal::SyncStatus);
        }
    }

    pub(crate) fn secrets(&self) -> &Arc<dyn Secrets> {
        &self.secrets
    }

    /// Everything the status bar and its details show.
    pub async fn status(&self) -> Result<SyncStatus, StoreError> {
        let (online, folder) = (self.online.load(Ordering::Relaxed), self.folder.clone());
        let app_version = self.app_version.clone();
        self.with_slot(move |slot| status_of(slot, online, app_version, &folder))
            .await
    }

    /// Opens the store again after the keychain or the disk did not answer.
    pub async fn reopen(&self) -> Result<(), StoreError> {
        let (folder, secrets, version) = (self.folder.clone(), Arc::clone(&self.secrets), self.app_version.clone());
        self.with_slot(move |slot| {
            if matches!(slot, Slot::Unavailable(_)) {
                *slot = open_slot(&folder, secrets.as_ref(), &version);
            }
            Ok(())
        })
        .await
    }

    /// Makes an empty store if there is none, with a key only the keychain holds.
    pub(crate) async fn ensure_store(&self) -> Result<(), StoreError> {
        let (folder, secrets, version) = (self.folder.clone(), Arc::clone(&self.secrets), self.app_version.clone());
        self.with_slot(move |slot| {
            if matches!(slot, Slot::Empty) {
                let key = match secrets.get(DB_KEY)? {
                    Some(key) => key,
                    None => {
                        let key = random_hex()?;
                        secrets.set(DB_KEY, &key)?;
                        key
                    }
                };
                *slot = open_file(&folder, &key, &version);
            }
            slot.store().map(drop)
        })
        .await
    }

    /// Deletes the store and both keychain entries, once a switched off till has nothing left to send.
    pub(crate) async fn wipe(&self) -> Result<(), StoreError> {
        let (folder, secrets) = (self.folder.clone(), Arc::clone(&self.secrets));
        self.with_slot(move |slot| wipe_slot(slot, &folder, secrets.as_ref()))
            .await?;
        for signal in [
            Signal::SyncStatus,
            Signal::Orders,
            Signal::Modules,
            Signal::Branding,
            Signal::Staff,
            Signal::Catalog,
        ] {
            self.signal(signal);
        }
        Ok(())
    }

    /// Puts an unreadable store aside under a new name, so the machine can be paired again. Its key stays in the
    /// keychain when there is one. Only after someone confirmed it (spec 0008, AC-24).
    pub async fn reset_store(&self) -> Result<(), StoreError> {
        let (folder, secrets) = (self.folder.clone(), Arc::clone(&self.secrets));
        self.with_slot(move |slot| {
            if !matches!(slot, Slot::Unreadable) {
                return Err(StoreError::rule("store_readable", "The till's data is fine"));
            }
            secrets.delete(DEVICE_TOKEN)?;
            // Colons are not allowed in a Windows file name.
            let time = Timestamp::now().to_string().replace([':', '.'], "-");
            for (from, to) in sidecars(&folder, STORE_FILE)
                .into_iter()
                .zip(sidecars(&folder, &format!("till-unreadable-{time}.db")))
            {
                match fs::rename(from, to) {
                    Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(disk(&error)),
                    _ => {}
                }
            }
            remove_note(&folder).map_err(|error| disk(&error))?;
            *slot = Slot::Empty;
            Ok(())
        })
        .await?;
        self.signal(Signal::SyncStatus);
        Ok(())
    }
}

impl Drop for Till {
    /// Closes the store before the lock goes, so the next copy never opens a file this one still writes.
    fn drop(&mut self) {
        self.store.close();
        if let Some(thread) = self.store_thread.take() {
            let _ = thread.join();
        }
    }
}

impl From<KeychainUnavailable> for StoreError {
    fn from(error: KeychainUnavailable) -> Self {
        StoreError::rule("keychain_unavailable", error.0)
    }
}

fn disk(error: &io::Error) -> StoreError {
    StoreError::Corrupt(format!("data folder: {error}"))
}

/// The database file and what SQLite keeps beside it.
fn sidecars(folder: &Path, file: &str) -> [PathBuf; 3] {
    ["", "-wal", "-shm"].map(|end| folder.join(format!("{file}{end}")))
}

fn wipe_slot(slot: &mut Slot, folder: &Path, secrets: &dyn Secrets) -> Result<(), StoreError> {
    let store = slot.store()?;
    // Checked here, on the store thread, so nothing can be added in between.
    if store.unsent()?.any || !store.identity()?.is_some_and(|till| till.revoked) {
        return Err(StoreError::rule("not_wipeable", "The till still has sales to send"));
    }
    // Closes the file first: Windows won't delete an open one.
    *slot = Slot::Empty;
    for path in sidecars(folder, STORE_FILE) {
        match fs::remove_file(path) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(disk(&error)),
            _ => {}
        }
    }
    remove_note(folder).map_err(|error| disk(&error))?;
    secrets.delete(DEVICE_TOKEN)?;
    secrets.delete(DB_KEY)?;
    Ok(())
}

fn open_slot(folder: &Path, secrets: &dyn Secrets, version: &str) -> Slot {
    if !folder.join(STORE_FILE).exists() {
        return Slot::Empty;
    }
    let key = match secrets.get(DB_KEY) {
        Ok(Some(key)) => key,
        // Only a clear "no such entry" means the key is lost.
        Ok(None) => return Slot::Unreadable,
        Err(error) => return Slot::Unavailable(error.0),
    };
    let mut slot = open_file(folder, &key, version);
    let Slot::Open(store) = &mut slot else { return slot };
    match check_identity(store, secrets) {
        Ok(Opened::Ready) => slot,
        Ok(Opened::TokenLost) => Slot::Unreadable,
        // The app stopped between the last confirmation and the wipe.
        Ok(Opened::Finished) => match wipe_slot(&mut slot, folder, secrets) {
            Ok(()) => Slot::Empty,
            Err(error) => {
                tracing::error!(%error, "the switched off till could not be wiped");
                slot
            }
        },
        Err(StoreError::Rule { message, .. }) => Slot::Unavailable(message),
        Err(error) => {
            tracing::error!(%error, "the store opened but could not be read");
            Slot::Unavailable("The till can't read its data right now".to_owned())
        }
    }
}

enum Opened {
    Ready,
    TokenLost,
    Finished,
}

fn check_identity(store: &mut Store, secrets: &dyn Secrets) -> Result<Opened, StoreError> {
    let Some(till) = store.identity()? else {
        return Ok(Opened::Ready);
    };
    if store.kept_token(till.till_id)?.is_none() && secrets.get(DEVICE_TOKEN)?.is_none() {
        return Ok(Opened::TokenLost);
    }
    if till.revoked {
        store.shrink()?;
        if !store.unsent()?.any {
            return Ok(Opened::Finished);
        }
    }
    Ok(Opened::Ready)
}

fn open_file(folder: &Path, key: &str, version: &str) -> Slot {
    let opened = Store::open(&folder.join(STORE_FILE), key).and_then(|store| {
        store.note_version(version).map_err(OpenError::Failed)?;
        Ok(store)
    });
    match opened {
        Ok(store) => Slot::Open(Box::new(store)),
        Err(OpenError::Unreadable) => Slot::Unreadable,
        Err(OpenError::Failed(error)) => {
            tracing::error!(%error, "the store could not be opened");
            Slot::Unavailable("The till can't open its data right now".to_owned())
        }
    }
}

/// 32 random bytes from the system.
pub(crate) fn random_bytes() -> Result<[u8; 32], StoreError> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|error| StoreError::Corrupt(format!("random numbers: {error}")))?;
    Ok(bytes)
}

fn random_hex() -> Result<String, StoreError> {
    Ok(random_bytes()?.iter().map(|byte| format!("{byte:02x}")).collect())
}

/// Rewrites the note beside the store when the code or the unsent count changed.
fn note_unsent(folder: &Path, slot: &mut Slot, noted: &mut Option<(String, i64)>) {
    let Slot::Open(store) = slot else {
        *noted = None;
        return;
    };
    let (Ok(Some(till)), Ok(unsent)) = (store.identity(), store.unsent()) else {
        return;
    };
    let current = (till.code, unsent.sales.get());
    if noted.as_ref() == Some(&current) {
        return;
    }
    let note = TillNote {
        till_code: current.0.clone(),
        unsent_count: current.1,
        updated_at: Timestamp::now().to_string(),
    };
    match write_note(folder, &note) {
        Ok(()) => *noted = Some(current),
        Err(error) => tracing::warn!(%error, "till-note.json could not be written"),
    }
}

fn status_of(slot: &mut Slot, online: bool, app_version: String, folder: &Path) -> Result<SyncStatus, StoreError> {
    let mut status = SyncStatus {
        state: TillState::Unpaired,
        till: None,
        online,
        ready: false,
        unsent_sales: SafeCount::ZERO,
        stuck_sales: SafeCount::ZERO,
        oldest_unsent_at: None,
        last_push_at: None,
        last_pull_at: None,
        last_error: None,
        clock_drift_ms: None,
        block: None,
        lost_till_code: None,
        lost_unsent_sales: None,
        app_version,
        os: std::env::consts::OS.to_owned(),
    };
    let store = match slot {
        Slot::Empty => return Ok(status),
        Slot::Unavailable(reason) => {
            status.state = TillState::KeychainUnavailable;
            status.last_error = Some(reason.clone());
            return Ok(status);
        }
        Slot::Unreadable => {
            status.state = TillState::StoreUnreadable;
            if let Some(note) = read_note(folder) {
                status.lost_till_code = Some(note.till_code);
                status.lost_unsent_sales = SafeCount::new(note.unsent_count).ok();
            }
            return Ok(status);
        }
        Slot::Open(store) => store,
    };
    let time = |text: Option<String>| text.and_then(|text| Timestamp::parse(&text).ok());
    let Some(till) = store.identity()? else {
        return Ok(status);
    };
    let (unsent, sync) = (store.unsent()?, store.sync_state()?);
    status.state = if till.revoked {
        TillState::Locked
    } else {
        TillState::Active
    };
    status.till = Some(TillIdentity {
        till_id: till.till_id,
        code: till.code,
        name: till.name,
        branch_id: till.branch_id,
        server_url: till.server_url,
        paired_at: Timestamp::parse(&till.paired_at)
            .map_err(|_| StoreError::Corrupt("till_identity.paired_at".to_owned()))?,
    });
    status.unsent_sales = unsent.sales;
    status.stuck_sales = unsent.stuck;
    status.oldest_unsent_at = unsent.oldest_at;
    status.last_push_at = time(sync.last_push_at);
    status.last_pull_at = time(sync.last_pull_at);
    status.ready = status.last_pull_at.is_some();
    status.last_error = sync.last_error;
    status.clock_drift_ms = sync.drift_ms;
    status.block = sync.block.map(SyncBlock::from);
    Ok(status)
}

/// The error a command answers with when its input can't be used.
pub(crate) fn rejected(code: &str, message: impl Into<String>) -> ErrorBody {
    error_body(code, message)
}
