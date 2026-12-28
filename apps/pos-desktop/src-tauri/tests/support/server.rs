use std::path::PathBuf;
use std::process::Stdio;

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::{Mutex, Semaphore, SemaphorePermit};

/// Each server is a Node process with its own database connections, so only a few run at once.
static SERVERS: Semaphore = Semaphore::const_new(3);

/// A real API on its own database (`apps/api/scripts/test-server.mjs`). Ends with this value.
pub struct Server {
    pub url: String,
    /// The owner's dashboard session, when the shop was made for the test.
    cookie: Option<String>,
    pipes: Mutex<(ChildStdin, Lines<BufReader<ChildStdout>>)>,
    _child: Child,
    _turn: SemaphorePermit<'static>,
}

impl Server {
    /// With the development shop in it.
    pub async fn start() -> Server {
        Server::run(&[], &[]).await
    }

    /// Without a shop, for a test that sets one up in the wizard, on the dashboard at `public_url`.
    pub async fn empty(setup_code: &str, public_url: &str) -> Server {
        Server::run(&["--empty"], &[("SETUP_CODE", setup_code), ("PUBLIC_URL", public_url)]).await
    }

    async fn run(args: &[&str], env: &[(&str, &str)]) -> Server {
        let turn = SERVERS.acquire().await.unwrap();
        let api = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../api");
        assert!(
            api.join("dist/main.js").exists(),
            "build the API first: pnpm test:till does"
        );
        let mut child = Command::new("node")
            .arg("scripts/test-server.mjs")
            .args(args)
            .envs(env.iter().copied())
            .current_dir(&api)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("node is on the PATH");
        let stdin = child.stdin.take().unwrap();
        let mut lines = BufReader::new(child.stdout.take().unwrap()).lines();
        let first = lines.next_line().await.unwrap().expect("the API did not start");
        let first: Value = serde_json::from_str(&first).unwrap();
        Server {
            url: first["url"].as_str().unwrap().to_owned(),
            cookie: first["cookie"].as_str().map(str::to_owned),
            pipes: Mutex::new((stdin, lines)),
            _child: child,
            _turn: turn,
        }
    }

    async fn ask(&self, command: Value) -> Value {
        let mut pipes = self.pipes.lock().await;
        pipes.0.write_all(format!("{command}\n").as_bytes()).await.unwrap();
        let answer = pipes.1.next_line().await.unwrap().expect("the test server ended");
        let answer: Value = serde_json::from_str(&answer).unwrap();
        assert!(answer.get("error").is_none(), "{command}: {answer}");
        answer
    }

    /// Runs SQL on the server's database.
    pub async fn sql(&self, text: &str) -> Vec<Value> {
        match self.ask(json!({ "cmd": "sql", "text": text })).await["rows"].take() {
            Value::Array(rows) => rows,
            other => panic!("not rows: {other}"),
        }
    }

    /// The first column of the first row, as a number.
    pub async fn count(&self, text: &str) -> i64 {
        let rows = self.sql(&format!("SELECT ({text})::int AS n")).await;
        rows[0]["n"].as_i64().unwrap()
    }

    pub async fn backup(&self) {
        self.ask(json!({ "cmd": "backup" })).await;
    }

    pub async fn restore(&self) {
        self.ask(json!({ "cmd": "restore" })).await;
    }

    /// Posts to a dashboard route as the owner.
    pub async fn dashboard(&self, path: &str, body: Value) -> Value {
        self.as_owner(reqwest::Method::POST, path, body).await
    }

    /// The same for a route that takes a PUT.
    pub async fn dashboard_put(&self, path: &str, body: Value) -> Value {
        self.as_owner(reqwest::Method::PUT, path, body).await
    }

    async fn as_owner(&self, method: reqwest::Method, path: &str, body: Value) -> Value {
        let url = format!("{}/api/v1/{path}", self.url);
        let request = reqwest::Client::new()
            .request(method, url)
            .header("cookie", self.cookie.as_deref().expect("the owner is signed in"));
        let answer = request.json(&body).send().await.unwrap();
        let status = answer.status();
        let body = answer.text().await.unwrap();
        assert!(status.is_success(), "{path}: {status} {body}");
        serde_json::from_str(&body).unwrap_or(Value::Null)
    }

    /// Adds a till in the branch with this code, and returns its ID and pairing code.
    pub async fn add_till(&self, branch: &str) -> (String, String) {
        let rows = self
            .sql(&format!("SELECT id FROM branches WHERE code = '{branch}'"))
            .await;
        let added = self
            .dashboard("tills", json!({ "name": "Front", "branchId": rows[0]["id"] }))
            .await;
        (
            added["till"]["id"].as_str().unwrap().to_owned(),
            added["pairingCode"].as_str().unwrap().to_owned(),
        )
    }
}
