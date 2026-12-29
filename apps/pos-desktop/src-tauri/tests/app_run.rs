//! The first sale from an empty database to the order in the dashboard, with both real apps (spec 0008, AC-28; spec
//! 0009, AC-24), with its receipt and drawer on a fake network printer (spec 0010, AC-19). This test leads: it drives the till through `tauri-driver` and cuts its network, and runs the
//! dashboard's two parts in Playwright (`apps/dashboard/e2e/full`). Linux only, in its own CI job.
//!
//! Run with `pnpm test:till-app`, which first builds the API, the dashboard and a test build of the app. It needs
//! Playwright's Chromium, `tauri-driver` and `WebKitWebDriver`; `TAURI_DRIVER` and `WEBKIT_WEB_DRIVER` name the last
//! two when they are not on the PATH. After a wanted change of the receipt, run it with `APPROVE=1` and look at
//! `tests/approved/first_sale.png` before you commit it.
#![cfg(target_os = "linux")]
#![allow(clippy::unwrap_used)]

#[allow(dead_code, unused_imports)]
mod support;

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use image::{GrayImage, Luma};
use printing::read_back::Seen;
use serde_json::{Value, json};
use support::{FakePrinter, Mood, Network, Server, Trouble};
use tokio::process::{Child, Command};

const PATIENCE: Duration = Duration::from_secs(30);
const SETUP_CODE: &str = "full-run-setup-code";
const CASHIER: &str = "Bisi";
const CASHIER_PIN: &str = "260713";
/// The owner `apps/dashboard/e2e/full/people.ts` sets up.
const OWNER: &str = "Ada Obi";
const OWNER_PIN: &str = "482915";

/// The copy `pnpm build:till-app-test` makes: `cargo test` replaces the one in `target/debug` with a plain build.
fn app() -> PathBuf {
    let app = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../target/till-app-test/pos-desktop");
    app.canonicalize()
        .expect("build the test app first: pnpm test:till-app does")
}

fn free_port() -> u16 {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    listener.local_addr().unwrap().port()
}

/// Ends this process and everything it started.
fn kill_group(child: &Child) {
    if let Some(group) = child.id() {
        let group = format!("-{group}");
        drop(std::process::Command::new("kill").args(["-9", "--", &group]).status());
    }
}

/// The built dashboard, on its own port.
struct Dashboard {
    url: String,
    /// Where Playwright leaves the pairing code.
    code_file: PathBuf,
    child: Option<Child>,
}

impl Dashboard {
    /// Its address is needed before it runs: the API only trusts requests from there.
    fn new() -> Dashboard {
        Dashboard {
            url: format!("http://127.0.0.1:{}", free_port()),
            code_file: PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("code-{}", uuid::Uuid::now_v7())),
            child: None,
        }
    }

    fn pnpm() -> Command {
        let mut pnpm = Command::new("pnpm");
        pnpm.current_dir(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../dashboard"));
        pnpm
    }

    async fn start(&mut self, api: &str) {
        let port = self.url.rsplit(':').next().unwrap();
        let child = Dashboard::pnpm()
            .arg("start")
            .env("PORT", port)
            .env("HOST", "127.0.0.1")
            .env("API_INTERNAL_URL", api)
            .process_group(0)
            .stdout(Stdio::null())
            .spawn()
            .expect("pnpm is on the PATH");
        self.child = Some(child);
        let started = Instant::now();
        while reqwest::get(format!("{}/setup", self.url)).await.is_err() {
            assert!(
                started.elapsed() < PATIENCE,
                "the dashboard did not start: is it built?"
            );
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }

    /// Runs one part of `apps/dashboard/e2e/full` in a real browser.
    async fn run(&self, part: &str) {
        let status = Dashboard::pnpm()
            .args([
                "exec",
                "playwright",
                "test",
                "--config",
                "playwright.full.config.ts",
                part,
            ])
            .env("DASHBOARD_URL", &self.url)
            .env("SETUP_CODE", SETUP_CODE)
            .env("CASHIER_NAME", CASHIER)
            .env("CASHIER_PIN", CASHIER_PIN)
            .env("PAIRING_CODE_FILE", &self.code_file)
            .status()
            .await
            .unwrap();
        assert!(status.success(), "{part} failed in the dashboard");
    }

    fn pairing_code(&self) -> String {
        std::fs::read_to_string(&self.code_file).unwrap()
    }
}

impl Drop for Dashboard {
    fn drop(&mut self) {
        self.child.iter().for_each(kill_group);
        drop(std::fs::remove_file(&self.code_file));
    }
}

/// `tauri-driver` with one data folder for the apps it starts. Speaks WebDriver over HTTP.
struct Driver {
    url: String,
    folder: PathBuf,
    http: reqwest::Client,
    session: Option<String>,
    child: Child,
}

impl Driver {
    async fn start() -> Driver {
        let folder = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("app-{}", uuid::Uuid::now_v7()));
        std::fs::create_dir_all(&folder).unwrap();
        let (port, native) = (free_port(), free_port());
        let mut command = Command::new(std::env::var_os("TAURI_DRIVER").unwrap_or("tauri-driver".into()));
        command.args(["--port", &port.to_string(), "--native-port", &native.to_string()]);
        if let Some(webkit) = std::env::var_os("WEBKIT_WEB_DRIVER") {
            command.arg("--native-driver").arg(webkit);
        }
        let child = command
            .env("STACKPOS_TILL_DATA", &folder)
            // Its own group, so it and everything it started can be ended together, also after a failure.
            .process_group(0)
            .stdout(Stdio::null())
            .spawn()
            .expect("tauri-driver is installed");
        let driver = Driver {
            url: format!("http://127.0.0.1:{port}"),
            folder,
            http: reqwest::Client::new(),
            session: None,
            child,
        };
        let started = Instant::now();
        while driver.http.get(format!("{}/status", driver.url)).send().await.is_err() {
            assert!(started.elapsed() < PATIENCE, "tauri-driver did not start");
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        driver
    }

    async fn post(&self, path: &str, body: Value) -> Result<Value, String> {
        let url = format!("{}/session{path}", self.url);
        let answer = self.http.post(url).json(&body).send().await.unwrap();
        let ok = answer.status().is_success();
        let body: Value = answer.json().await.unwrap();
        if ok {
            Ok(body["value"].clone())
        } else {
            Err(body["value"].to_string())
        }
    }

    async fn open_app(&mut self) {
        let options = json!({ "alwaysMatch": { "tauri:options": { "application": app() } } });
        let opened = self.post("", json!({ "capabilities": options })).await.unwrap();
        self.session = Some(opened["sessionId"].as_str().unwrap().to_owned());
    }

    /// Ends the app the hard way, as a power cut would.
    async fn kill_app(&mut self) {
        let killed = std::fs::read_dir("/proc")
            .unwrap()
            .filter_map(|entry| Some(entry.ok()?.path()))
            .filter(|process| is_our_app(process, &self.folder))
            .filter_map(|process| process.file_name()?.to_str().map(str::to_owned))
            .collect::<Vec<_>>();
        assert_eq!(killed.len(), 1, "one app runs on this folder");
        let status = Command::new("kill").arg("-9").arg(&killed[0]).status().await.unwrap();
        assert!(status.success());
        self.close().await;
    }

    async fn close(&mut self) {
        if let Some(session) = self.session.take() {
            let url = format!("{}/session/{session}", self.url);
            drop(self.http.delete(url).send().await);
        }
    }

    async fn in_session(&self, path: &str, body: Value) -> Result<Value, String> {
        let session = self.session.as_deref().expect("the app is open");
        self.post(&format!("/{session}{path}"), body).await
    }

    /// Waits for the element this XPath names, and returns its WebDriver ID.
    async fn find(&self, xpath: &str) -> String {
        let started = Instant::now();
        loop {
            let found = self
                .in_session("/element", json!({ "using": "xpath", "value": xpath }))
                .await;
            match found {
                Ok(element) => {
                    return element
                        .as_object()
                        .unwrap()
                        .values()
                        .next()
                        .unwrap()
                        .as_str()
                        .unwrap()
                        .into();
                }
                Err(_) if started.elapsed() < PATIENCE => tokio::time::sleep(Duration::from_millis(150)).await,
                Err(error) => panic!("never saw {xpath}: {error}\n{}", self.page_text().await),
            }
        }
    }

    async fn page_text(&self) -> String {
        let script = json!({ "script": "return document.body.innerText", "args": [] });
        self.in_session("/execute/sync", script).await.unwrap().to_string()
    }

    async fn see(&self, words: &str) {
        self.find(&format!("//*[contains(normalize-space(text()), \"{words}\")]"))
            .await;
    }

    async fn press(&self, button: &str) {
        self.click(&format!(
            "//button[not(@disabled)][normalize-space(.)=\"{button}\" or starts-with(@aria-label, \"{button}\")]"
        ))
        .await;
    }

    /// Presses a card by the words on it: its real button is there for the keyboard and screen readers only.
    async fn press_card(&self, words: &str) {
        self.click(&format!("//li//*[normalize-space(text())=\"{words}\"]"))
            .await;
    }

    async fn click(&self, xpath: &str) {
        let element = self.find(xpath).await;
        self.in_session(&format!("/element/{element}/click"), json!({}))
            .await
            .unwrap();
    }

    /// Enters digits on the keys of a keypad.
    async fn enter(&self, digits: &str) {
        for digit in digits.chars() {
            self.press(&digit.to_string()).await;
        }
    }

    /// Types over what a field holds.
    async fn replace(&self, label: &str, text: &str) {
        let element = self
            .find(&format!("//input[@id=//label[contains(., \"{label}\")]/@for]"))
            .await;
        // End, then Backspace for each letter, as a person would. No field here holds more than this.
        let keys = format!("\u{e010}{}{text}", "\u{e003}".repeat(12));
        self.in_session(&format!("/element/{element}/value"), json!({ "text": keys }))
            .await
            .unwrap();
    }

    async fn type_into(&self, label: &str, text: &str) {
        let element = self
            .find(&format!("//input[@id=//label[contains(., \"{label}\")]/@for]"))
            .await;
        self.in_session(&format!("/element/{element}/value"), json!({ "text": text }))
            .await
            .unwrap();
    }
}

impl Drop for Driver {
    fn drop(&mut self) {
        kill_group(&self.child);
        drop(std::fs::remove_dir_all(&self.folder));
    }
}

fn is_our_app(process: &Path, folder: &Path) -> bool {
    let runs_app = std::fs::read_link(process.join("exe")).is_ok_and(|exe| exe == app());
    let wanted = format!("STACKPOS_TILL_DATA={}", folder.display());
    runs_app
        && std::fs::read(process.join("environ"))
            .is_ok_and(|environ| environ.split(|byte| *byte == 0).any(|entry| entry == wanted.as_bytes()))
}

/// What came out of the printer, as one picture.
fn receipt(printer: &FakePrinter) -> GrayImage {
    let done = printer.done();
    let parts: Vec<_> = done
        .iter()
        .filter_map(|seen| {
            if let Seen::Picture(part) = seen {
                Some(part)
            } else {
                None
            }
        })
        .collect();
    assert!(parts.iter().all(|part| part.live_commands == 0));
    let dots: Vec<u8> = parts
        .iter()
        .flat_map(|part| (0..part.rows).flat_map(move |y| (0..part.dots).map(move |x| part.is_black(x, y))))
        .map(|black| if black { 0 } else { 255 })
        .collect();
    let width = parts[0].dots;
    GrayImage::from_raw(width as u32, (dots.len() / width) as u32, dots).unwrap()
}

/// Compares with the approved receipt. Only the line with the date and time may differ, since that is today's.
fn check_receipt(printed: &GrayImage) {
    /// Where that line is, in rows of dots.
    const DATE_LINE: std::ops::Range<u32> = 134..168;
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/approved/first_sale.png");
    if std::env::var_os("APPROVE").is_some() {
        printed.save(&path).unwrap();
        return;
    }
    let approved = image::open(&path).unwrap().into_luma8();
    assert_eq!(
        printed.dimensions(),
        approved.dimensions(),
        "the receipt's size changed"
    );
    let same = |x, y| printed.get_pixel(x, y) == approved.get_pixel(x, y);
    let other = (0..printed.height())
        .filter(|y| !DATE_LINE.contains(y) && (0..printed.width()).any(|x| !same(x, *y)))
        .collect::<Vec<_>>();
    assert!(other.is_empty(), "these rows of the receipt differ: {other:?}");
    let has_date = DATE_LINE
        .into_iter()
        .any(|y| (0..printed.width()).any(|x| *printed.get_pixel(x, y) == Luma([0])));
    assert!(has_date, "the date and time are missing");
}

#[tokio::test(flavor = "multi_thread")]
#[ignore = "drives the built app: pnpm test:till-app"]
async fn the_first_sale_from_an_empty_database_to_the_dashboard() {
    let mut dashboard = Dashboard::new();
    let server = Server::empty(SETUP_CODE, &dashboard.url).await;
    dashboard.start(&server.url).await;
    dashboard.run("before-sale").await;

    let network = Network::to(&server.url).await;
    let mut driver = Driver::start().await;
    driver.open_app().await;
    driver.see("Set up this till").await;
    driver.type_into("Server address", &network.url).await;
    driver.type_into("Pairing code", &dashboard.pairing_code()).await;
    driver.press("Pair this till").await;
    driver.see("Who is selling?").await;
    driver.see("All sales sent").await;

    // Everything from here to the change works without the server, also setting up the printer.
    network.set(Trouble::Cut).await;
    let printer = FakePrinter::start(Mood::Fine);
    driver.press_card(OWNER).await;
    driver.enter(OWNER_PIN).await;
    driver.press("Printer: Not set up").await;
    driver.type_into("Address", "127.0.0.1").await;
    driver.replace("Port", &printer.port.to_string()).await;
    driver.press("Save").await;
    // The dialog closes, and the button stops saying "Not set up".
    driver.find("//button[normalize-space(.)=\"Printer\"]").await;
    driver.press("Lock").await;

    driver.press_card(CASHIER).await;
    driver.enter(CASHIER_PIN).await;
    driver.press_card("Palm oil 1L").await;
    driver.press("Pay").await;
    driver.enter("2000").await;
    driver.press("Take payment").await;
    driver.see("Give change").await;
    driver.see("500.00").await;
    driver.see("Receipt printed").await;
    assert_eq!(printer.words(), ["pulse", "picture", "cut"]);
    check_receipt(&receipt(&printer));
    driver.see("1 sale not sent").await;
    driver.see("Offline").await;
    assert_eq!(server.count("SELECT count(*) FROM orders").await, 0);

    driver.kill_app().await;
    driver.open_app().await;
    // A new start is locked, and the sale is still there.
    driver.see("Who is selling?").await;
    driver.see("1 sale not sent").await;

    network.set(Trouble::None).await;
    driver.press("Sync details").await;
    driver.press("Sync now").await;
    driver.see("All sales sent").await;
    let done = "SELECT count(*) FROM orders WHERE status = 'completed' AND invoice_no IS NOT NULL";
    assert_eq!(server.count(done).await, 1);
    assert_eq!(server.count("SELECT count(*) FROM orders").await, 1);
    assert_eq!(server.count("SELECT count(*) FROM payments").await, 1);
    // Nothing prints or opens again by itself, not even after the power cut.
    assert_eq!(printer.words(), ["pulse", "picture", "cut"]);
    driver.close().await;

    dashboard.run("after-sale").await;
}
