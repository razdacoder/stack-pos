//! Printing receipts and opening the drawer (spec 0010). One thread does all of it, one job at a time, in the order
//! it was asked for. Nothing here changes a sale, and no job outlives the app.

mod system;
#[cfg(test)]
mod tests;
mod wire;

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, SyncSender, TrySendError, sync_channel};
use std::thread;
use std::time::Instant;

use pos_types::ids::OrderId;
use pos_types::tauri::{
    FindPrintersResult, PrintMode, PrintOutcome, PrinterConnection, PrinterSettings, ReceiptDocument, ReceiptFacts,
};
use pos_types::{DrawerPin, SafeCount, Timestamp};
use printing::escpos::{self, Pin, Trouble};
use printing::{Paper, Press, Print};
use tokio::sync::oneshot;

pub use system::{Installed, SystemPrinters};
pub use wire::Waits;

use crate::store::StoreError;
use crate::till::{Signal, StoreLink, Till};

/// The most jobs that wait. A person presses again long before this.
const MAX_WAITING: usize = 20;
const PAPERS: [i64; 3] = [576, 512, 384];
const BAUDS: [i64; 5] = [9600, 19200, 38400, 57600, 115_200];
const MAX_NAME: usize = 255;

/// Why a job did not come out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Problem {
    Unreachable,
    NoPaper,
    CoverOpen,
    Error,
    Busy,
}

impl From<Trouble> for Problem {
    fn from(trouble: Trouble) -> Problem {
        match trouble {
            Trouble::NoPaper => Problem::NoPaper,
            Trouble::CoverOpen => Problem::CoverOpen,
            Trouble::Error => Problem::Error,
        }
    }
}

impl From<Problem> for StoreError {
    fn from(problem: Problem) -> StoreError {
        let (code, message) = match problem {
            Problem::Unreachable => ("printer_unreachable", "The till can't reach the printer"),
            Problem::NoPaper => ("printer_no_paper", "The printer is out of paper"),
            Problem::CoverOpen => ("printer_cover_open", "The printer's cover is open"),
            Problem::Error => ("printer_error", "The printer reported an error"),
            Problem::Busy => ("printer_busy", "Too many prints are waiting"),
        };
        StoreError::rule(code, message)
    }
}

/// What a job does.
enum Work {
    Receipt {
        order: OrderId,
        receipt: Box<ReceiptDocument>,
    },
    Test(Box<ReceiptDocument>),
    /// Opens the drawer for a sale, whose mark is set already.
    SaleDrawer(OrderId),
    Drawer,
}

/// What came of a job.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Printed {
    pub outcome: PrintOutcome,
    pub copy: bool,
}

type Answer = Result<Printed, StoreError>;

struct Job {
    work: Work,
    settings: PrinterSettings,
    answer: oneshot::Sender<Answer>,
}

/// The way to the printer thread. It ends once this is gone and the last job is done.
#[derive(Clone)]
pub struct Printer {
    jobs: SyncSender<Job>,
}

impl Printer {
    pub fn start(store: StoreLink, system: Arc<dyn SystemPrinters>, waits: Waits) -> std::io::Result<Printer> {
        let (jobs, inbox) = sync_channel(MAX_WAITING);
        let worker = Worker {
            store,
            system,
            waits,
            press: None,
        };
        thread::Builder::new()
            .name("till-printer".to_owned())
            .spawn(move || worker.run(&inbox))?;
        Ok(Printer { jobs })
    }

    /// Puts a job in the queue. Never waits, so the store's thread may do it.
    fn ask(&self, work: Work, settings: PrinterSettings) -> Result<oneshot::Receiver<Answer>, StoreError> {
        let (answer, result) = oneshot::channel();
        let job = Job { work, settings, answer };
        match self.jobs.try_send(job) {
            Ok(()) => Ok(result),
            Err(TrySendError::Full(_)) => Err(Problem::Busy.into()),
            Err(TrySendError::Disconnected(_)) => Err(gone()),
        }
    }
}

fn gone() -> StoreError {
    StoreError::Corrupt("the printer thread stopped".to_owned())
}

/// What lives on the printer thread.
struct Worker {
    store: StoreLink,
    system: Arc<dyn SystemPrinters>,
    waits: Waits,
    /// Made for the first picture, and kept: reading the fonts takes a moment.
    press: Option<Press>,
}

impl Worker {
    fn run(mut self, inbox: &Receiver<Job>) {
        for job in inbox {
            // A bug in one job must not stop every print until the next start.
            let answer = catch_unwind(AssertUnwindSafe(|| self.job(&job))).unwrap_or_else(|_| {
                self.press = None;
                Err(StoreError::Corrupt("a print job panicked".to_owned()))
            });
            // Nobody listening means the screen moved on.
            let _ = job.answer.send(answer);
        }
    }

    fn job(&mut self, job: &Job) -> Answer {
        let started = Instant::now();
        let mut bytes = 0;
        let (answer, kind) = match &job.work {
            Work::Receipt { order, receipt } => {
                let answer = self.receipt(*order, receipt, &job.settings, &mut bytes);
                let copy = answer.as_ref().is_ok_and(|printed| printed.copy);
                (answer, if copy { "copy" } else { "receipt" })
            }
            Work::Test(receipt) => (self.print(receipt, false, &job.settings, &mut bytes), "test"),
            Work::SaleDrawer(order) => {
                let order = *order;
                let opened = self.drawer(&job.settings, &mut bytes);
                if opened.is_err()
                    && let Err(error) = self.store.wait_for(move |store| store.undo_sale_drawer(order))
                {
                    tracing::error!(%error, "the drawer's mark could not be removed");
                }
                (opened, "drawer")
            }
            Work::Drawer => (self.drawer(&job.settings, &mut bytes), "drawer"),
        };
        let connection = match job.settings.connection {
            PrinterConnection::System { .. } => "system",
            PrinterConnection::Network { .. } => "network",
            PrinterConnection::Serial { .. } => "serial",
        };
        let (mode, ms) = (job.settings.mode.to_string(), started.elapsed().as_millis());
        match &answer {
            Ok(printed) => {
                tracing::info!(kind, connection, mode, bytes, ms, outcome = %printed.outcome, "print.done");
            }
            Err(error) => {
                let code = error.to_body().code;
                tracing::warn!(kind, connection, mode, bytes, ms, code = %code, "print.failed");
            }
        }
        answer
    }

    fn receipt(
        &mut self,
        order: OrderId,
        receipt: &ReceiptDocument,
        settings: &PrinterSettings,
        bytes: &mut usize,
    ) -> Answer {
        // Decided now, not when it was asked for: two quick presses give one original and one copy.
        let copy = self.store.wait_for(move |store| store.is_copy(order))?;
        let printed = self.print(receipt, copy, settings, bytes)?;
        if let Err(error) = self.store.wait_for(move |store| store.mark_printed(order)) {
            // It is on paper. At worst the next one lacks its COPY.
            tracing::error!(%error, "a print could not be noted");
        }
        Ok(printed)
    }

    fn print(
        &mut self,
        document: &ReceiptDocument,
        copy: bool,
        settings: &PrinterSettings,
        bytes: &mut usize,
    ) -> Answer {
        let logo = match settings.mode {
            PrintMode::Picture => self.store.wait_for(|store| store.receipt_logo())?,
            PrintMode::Text => None,
        };
        let paper = Paper {
            dots: small(settings.dots),
            mode: settings.mode,
            cutter: settings.cutter,
        };
        let print = Print {
            document,
            copy,
            logo: logo.as_deref(),
        };
        let mut receipt = self.press.get_or_insert_with(Press::new).receipt(&print, &paper);
        *bytes = receipt.body.len() + receipt.end.len();
        let outcome = match &settings.connection {
            PrinterConnection::System { name } => {
                receipt.body.append(&mut receipt.end);
                self.hand_over(name, &receipt.body)?;
                PrintOutcome::Sent
            }
            other => self.talk(other)?.print(&receipt)?,
        };
        Ok(Printed { outcome, copy })
    }

    fn drawer(&mut self, settings: &PrinterSettings, bytes: &mut usize) -> Answer {
        let pin = match settings.drawer {
            DrawerPin::Pin5 => Pin::Five,
            DrawerPin::Pin2 | DrawerPin::None => Pin::Two,
        };
        let pulse = escpos::pulse(pin);
        *bytes = pulse.len();
        match &settings.connection {
            PrinterConnection::System { name } => self.hand_over(name, &pulse)?,
            other => self.talk(other)?.pulse(&pulse)?,
        }
        Ok(Printed {
            outcome: PrintOutcome::Sent,
            copy: false,
        })
    }

    fn hand_over(&self, name: &str, bytes: &[u8]) -> Result<(), Problem> {
        if !self.system.is_ready(name) {
            return Err(Problem::Unreachable);
        }
        self.system.send(name, bytes).map_err(|error| {
            tracing::warn!(error, "the system's printer took nothing");
            Problem::Error
        })
    }

    fn talk(&self, connection: &PrinterConnection) -> Result<wire::Talk, Problem> {
        let wire = match connection {
            PrinterConnection::Network { host, port } => {
                let port = u16::try_from(port.get()).map_err(|_| Problem::Unreachable)?;
                wire::connect_network(host, port, self.waits)
            }
            PrinterConnection::Serial { port, baud } => wire::connect_serial(port, small(*baud), self.waits),
            PrinterConnection::System { .. } => Err(Problem::Unreachable),
        }?;
        Ok(wire::Talk::new(wire, self.waits))
    }
}

fn small(count: SafeCount) -> u32 {
    u32::try_from(count.get()).unwrap_or_default()
}

/// Checks settings before they are used or stored, and tidies the address.
fn checked(mut settings: PrinterSettings) -> Result<PrinterSettings, StoreError> {
    let invalid = |what: &str| StoreError::rule("printer_settings_invalid", what);
    let is_name = |name: &str| {
        !name.trim().is_empty()
            && name.len() <= MAX_NAME
            && !name.starts_with('-')
            && !name.contains(|sign: char| sign.is_control())
    };
    match &mut settings.connection {
        PrinterConnection::System { name } if is_name(name) => {}
        PrinterConnection::System { .. } => return Err(invalid("Choose a printer")),
        PrinterConnection::Network { host, port } => {
            let address = || StoreError::rule("printer_address_invalid", "The printer has to be on the shop's network");
            let found = Some(&*host)
                .filter(|host| host.len() <= MAX_NAME)
                .and_then(|host| sync_protocol::local_host(host));
            *host = found.ok_or_else(address)?;
            if !(1..=65535).contains(&port.get()) {
                return Err(address());
            }
        }
        PrinterConnection::Serial { port, baud } => {
            *port = port.trim().to_owned();
            if !is_name(port) || !BAUDS.contains(&baud.get()) {
                return Err(invalid("Choose a serial port and a speed"));
            }
        }
    }
    if PAPERS.contains(&settings.dots.get()) {
        Ok(settings)
    } else {
        Err(invalid("Choose a paper width"))
    }
}

/// Waits for a job that was put in the queue.
async fn answer(waiting: oneshot::Receiver<Answer>) -> Answer {
    waiting.await.map_err(|_| gone())?
}

impl Till {
    pub async fn save_printer_settings(&self, settings: PrinterSettings) -> Result<PrinterSettings, StoreError> {
        self.with_store(move |store| {
            // Who asks comes first: a cashier learns nothing about what a good address is.
            store.check_may_set_printer()?;
            let settings = checked(settings)?;
            store.save_printer_settings(&settings)?;
            Ok(settings)
        })
        .await
    }

    /// The printers and ports this computer knows. Only for someone logged in.
    pub async fn find_printers(&self) -> Result<FindPrintersResult, StoreError> {
        self.with_store(|store| store.check_logged_in()).await?;
        let system = Arc::clone(&self.system_printers);
        let found = tokio::task::spawn_blocking(move || {
            let mut serial_ports: Vec<String> = serialport::available_ports()
                .unwrap_or_default()
                .into_iter()
                .map(|port| port.port_name)
                .collect();
            serial_ports.sort();
            system.list().map(|system| FindPrintersResult { serial_ports, system })
        });
        found.await.map_err(|_| gone())?.map_err(|error| {
            tracing::warn!(error, "the system's printers can't be listed");
            StoreError::rule(
                "printers_unavailable",
                "This computer can't list its printers right now",
            )
        })
    }

    /// Prints a test page, with settings that are not saved yet when given.
    pub async fn test_print(
        &self,
        receipt: ReceiptDocument,
        settings: Option<PrinterSettings>,
    ) -> Result<PrintOutcome, StoreError> {
        let printer = self.printer.clone();
        let waiting = self
            .with_store(move |store| {
                let settings = match settings {
                    Some(settings) => {
                        store.check_may_set_printer()?;
                        checked(settings)?
                    }
                    None => store.printer_for_test()?,
                };
                printer.ask(Work::Test(Box::new(receipt)), settings)
            })
            .await?;
        Ok(answer(waiting).await?.outcome)
    }

    pub async fn receipt_facts(&self, order: OrderId) -> Result<ReceiptFacts, StoreError> {
        self.with_store(move |store| store.receipt_facts(order, Timestamp::now()))
            .await
    }

    pub async fn print_receipt(&self, order: OrderId, receipt: ReceiptDocument) -> Answer {
        let printer = self.printer.clone();
        let receipt = Box::new(receipt);
        let waiting = self
            .with_store(move |store| {
                let settings = store.printer_for(order, Timestamp::now())?;
                printer.ask(Work::Receipt { order, receipt }, settings)
            })
            .await?;
        answer(waiting).await
    }

    /// Opens the drawer once for a cash sale of just now. `false` when there was nothing to open.
    pub async fn open_drawer_for_sale(&self, order: OrderId) -> Result<bool, StoreError> {
        let printer = self.printer.clone();
        let waiting = self
            .with_store(move |store| {
                let Some(settings) = store.begin_sale_drawer(order, Timestamp::now())? else {
                    return Ok(None);
                };
                // In the queue before anything else can be, so the drawer comes before the receipt.
                match printer.ask(Work::SaleDrawer(order), settings) {
                    Ok(waiting) => Ok(Some(waiting)),
                    Err(error) => {
                        store.undo_sale_drawer(order)?;
                        Err(error)
                    }
                }
            })
            .await?;
        match waiting {
            Some(waiting) => answer(waiting).await.map(|_| true),
            None => Ok(false),
        }
    }

    /// Opens the drawer without a sale. Who and when is saved first, and stays also when the drawer does not open.
    pub async fn open_drawer(&self) -> Result<(), StoreError> {
        let settings = self.with_store(|store| store.begin_drawer(Timestamp::now())).await?;
        self.push_wake.notify_one();
        self.signal(Signal::SyncStatus);
        answer(self.printer.ask(Work::Drawer, settings)?).await.map(drop)
    }
}
