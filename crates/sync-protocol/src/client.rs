use std::time::Duration;

use pos_types::ids::OrderId;
use pos_types::sync::{
    OrderSyncState, PairTillRequest, PairTillResponse, SyncPullRequest, SyncPushRequest, SyncPushResponse,
    TakeOverRequest,
};
use reqwest::header::{CONTENT_TYPE, HeaderMap, RETRY_AFTER};
use reqwest::{Client, RequestBuilder, Response, redirect};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use tokio::time::{Instant, timeout, timeout_at};
use url::Url;

use crate::ndjson::LineSplitter;

/// How long any request but a pull may take.
pub const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
/// How long a whole pull may take.
pub const PULL_TIMEOUT: Duration = Duration::from_secs(5 * 60);
/// How long a pull may stay silent.
const PULL_SILENCE: Duration = Duration::from_secs(30);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// An answer that is not a pull is never near this big.
const MAX_ANSWER_BYTES: usize = 8 * 1024 * 1024;
/// The API takes logos up to 256 KB; anything much bigger is not one.
const MAX_LOGO_BYTES: usize = 1024 * 1024;

/// Our API answered, and said no.
#[derive(Debug, Clone, PartialEq)]
pub struct Refusal {
    /// The HTTP status.
    pub status: u16,
    /// The error code of the body, e.g. `till_revoked`.
    pub code: String,
    /// The English message of the body.
    pub message: String,
    /// The body's details, when it has any.
    pub details: Option<Value>,
    /// How long the server asked us to wait.
    pub retry_after: Option<Duration>,
}

/// Why a call brought no result.
#[derive(Debug, Clone, PartialEq)]
pub enum CallError {
    /// No answer from our API: the network is down, or something else answered (a hotel login page, a proxy).
    Unreachable {
        /// What went wrong, without the address.
        reason: String,
        /// How long whoever did answer asked us to wait.
        retry_after: Option<Duration>,
    },
    /// Our API answered with an error.
    Refused(Refusal),
}

impl CallError {
    fn unreachable(reason: impl Into<String>) -> CallError {
        CallError::Unreachable {
            reason: reason.into(),
            retry_after: None,
        }
    }

    /// The error code, when our API gave one.
    pub fn code(&self) -> Option<&str> {
        match self {
            CallError::Refused(refusal) => Some(&refusal.code),
            CallError::Unreachable { .. } => None,
        }
    }

    /// How long the other side asked us to wait.
    pub fn retry_after(&self) -> Option<Duration> {
        match self {
            CallError::Refused(refusal) => refusal.retry_after,
            CallError::Unreachable { retry_after, .. } => *retry_after,
        }
    }
}

impl std::fmt::Display for CallError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CallError::Unreachable { reason, .. } => f.write_str(reason),
            CallError::Refused(refusal) => write!(f, "{} ({})", refusal.message, refusal.code),
        }
    }
}

impl std::error::Error for CallError {}

impl From<reqwest::Error> for CallError {
    fn from(error: reqwest::Error) -> Self {
        let reason = if error.is_timeout() {
            "The server took too long to answer"
        } else if error.is_connect() {
            "The server can't be reached"
        } else {
            "The connection to the server broke"
        };
        CallError::unreachable(reason)
    }
}

/// The logo as the server describes it, with its bytes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Logo {
    /// `image/png` or `image/webp`.
    pub mime: String,
    /// Pixels.
    pub width: i64,
    /// Pixels.
    pub height: i64,
    /// The image file.
    pub bytes: Vec<u8>,
}

/// Speaks to one Stackpos server. Never follows a redirect, and never puts a token in an address or an error.
#[derive(Clone)]
pub struct ApiClient {
    http: Client,
    base: Url,
}

impl ApiClient {
    /// A client for the server at `base`, naming itself with this app version.
    pub fn new(base: Url, app_version: &str) -> Result<ApiClient, CallError> {
        let version = app_version
            .parse()
            .map_err(|_| CallError::unreachable("The app version is not a header value"))?;
        let http = Client::builder()
            .redirect(redirect::Policy::none())
            // The server is on this network or on HTTPS: a proxy setting must not send a token elsewhere.
            .no_proxy()
            .connect_timeout(CONNECT_TIMEOUT)
            .default_headers(HeaderMap::from_iter([(
                reqwest::header::HeaderName::from_static("x-client-version"),
                version,
            )]))
            .build()?;
        Ok(ApiClient { http, base })
    }

    /// The server this client speaks to.
    pub fn base(&self) -> &Url {
        &self.base
    }

    /// `POST /till/pair`.
    pub async fn pair(&self, request: &PairTillRequest) -> Result<PairTillResponse, CallError> {
        call(self.post("till/pair", request)?).await
    }

    /// `POST /till/sync/push`.
    pub async fn push(&self, token: &str, request: &SyncPushRequest) -> Result<SyncPushResponse, CallError> {
        call(self.post("till/sync/push", request)?.bearer_auth(token)).await
    }

    /// `POST /till/orders/:orderId/take-over`.
    pub async fn take_over(
        &self,
        token: &str,
        order: OrderId,
        request: &TakeOverRequest,
    ) -> Result<OrderSyncState, CallError> {
        let path = format!("till/orders/{order}/take-over");
        call(self.post(&path, request)?.bearer_auth(token)).await
    }

    /// `POST /till/sync/pull`, once its answer starts. Read it with [`PullStream::next_line`].
    pub async fn pull(&self, token: &str, request: &SyncPullRequest) -> Result<PullStream, CallError> {
        let deadline = Instant::now() + PULL_TIMEOUT;
        let sent = self.post("till/sync/pull", request)?.bearer_auth(token).send();
        let response = timeout(REQUEST_TIMEOUT, sent)
            .await
            .map_err(|_| CallError::unreachable("The server took too long to answer"))??;
        if !response.status().is_success() {
            return Err(refusal(response).await);
        }
        if !is_type(&response, "application/x-ndjson") {
            return Err(CallError::unreachable("Something other than the server answered"));
        }
        Ok(PullStream {
            response,
            lines: LineSplitter::default(),
            deadline,
        })
    }

    /// Does our API answer at this address? Asks for the public branding, which needs no token.
    pub async fn is_server(&self) -> Result<(), CallError> {
        #[derive(serde::Deserialize)]
        struct Branding {
            #[serde(rename = "currencyCode")]
            _currency_code: String,
        }
        let _: Branding = call(self.http.get(self.address("branding")?).timeout(REQUEST_TIMEOUT)).await?;
        Ok(())
    }

    /// The business logo, from the address the public `GET /branding` names. `None` when there is none.
    pub async fn logo(&self) -> Result<Option<Logo>, CallError> {
        #[derive(serde::Deserialize)]
        struct Branding {
            logo: Option<Described>,
        }
        #[derive(serde::Deserialize)]
        struct Described {
            url: String,
            mime: String,
            width: i64,
            height: i64,
        }
        let branding: Branding = call(self.http.get(self.address("branding")?).timeout(REQUEST_TIMEOUT)).await?;
        let Some(logo) = branding.logo else { return Ok(None) };
        let url = self
            .base
            .join(&logo.url)
            .map_err(|_| CallError::unreachable("The logo has no usable address"))?;
        let response = self.http.get(url).timeout(REQUEST_TIMEOUT).send().await?;
        if !response.status().is_success() {
            return Err(CallError::unreachable("The logo could not be downloaded"));
        }
        let bytes = read_body(response, MAX_LOGO_BYTES).await?;
        Ok(Some(Logo {
            mime: logo.mime,
            width: logo.width,
            height: logo.height,
            bytes,
        }))
    }

    fn address(&self, path: &str) -> Result<Url, CallError> {
        self.base
            .join(&format!("/api/v1/{path}"))
            .map_err(|_| CallError::unreachable("The server address is not usable"))
    }

    fn post(&self, path: &str, body: &impl Serialize) -> Result<RequestBuilder, CallError> {
        Ok(self.http.post(self.address(path)?).json(body))
    }
}

/// The lines of a running pull.
pub struct PullStream {
    response: Response,
    lines: LineSplitter,
    deadline: Instant,
}

impl PullStream {
    /// The next line, or `None` when the stream closed. The pull counts only if `end` came before that.
    pub async fn next_line(&mut self) -> Result<Option<Value>, CallError> {
        loop {
            if let Some(line) = self.lines.next_line() {
                return serde_json::from_slice(line)
                    .map(Some)
                    .map_err(|_| CallError::unreachable("The download is damaged"));
            }
            let until = self.deadline.min(Instant::now() + PULL_SILENCE);
            let chunk = timeout_at(until, self.response.chunk())
                .await
                .map_err(|_| CallError::unreachable("The download took too long"))??;
            let Some(chunk) = chunk else { return Ok(None) };
            self.lines
                .push(&chunk)
                .map_err(|_| CallError::unreachable("The download is damaged"))?;
        }
    }
}

async fn call<T: DeserializeOwned>(request: RequestBuilder) -> Result<T, CallError> {
    let response = request.timeout(REQUEST_TIMEOUT).send().await?;
    if !response.status().is_success() {
        return Err(refusal(response).await);
    }
    let body = read_body(response, MAX_ANSWER_BYTES).await?;
    serde_json::from_slice(&body).map_err(|_| CallError::unreachable("Something other than the server answered"))
}

/// Tells our API's own refusal from an error page of something in between: only ours has our error body.
async fn refusal(response: Response) -> CallError {
    let status = response.status().as_u16();
    let retry_after = retry_after(response.headers());
    let body = match timeout(REQUEST_TIMEOUT, read_body(response, MAX_ANSWER_BYTES)).await {
        Ok(Ok(body)) => body,
        _ => Vec::new(),
    };
    match serde_json::from_slice::<pos_types::ErrorResponse>(&body) {
        Ok(answer) => CallError::Refused(Refusal {
            status,
            code: String::from(answer.error.code),
            message: answer.error.message,
            details: answer.error.details,
            retry_after,
        }),
        Err(_) => CallError::Unreachable {
            reason: format!("Something other than the server answered ({status})"),
            retry_after,
        },
    }
}

async fn read_body(mut response: Response, limit: usize) -> Result<Vec<u8>, CallError> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await? {
        body.extend_from_slice(&chunk);
        if body.len() > limit {
            return Err(CallError::unreachable("The answer is too big"));
        }
    }
    Ok(body)
}

fn is_type(response: &Response, mime: &str) -> bool {
    response
        .headers()
        .get(CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| {
            value
                .split(';')
                .next()
                .is_some_and(|own| own.trim().eq_ignore_ascii_case(mime))
        })
}

/// `Retry-After` in seconds. The date form is not used by anything we talk to.
fn retry_after(headers: &HeaderMap) -> Option<Duration> {
    let seconds: u64 = headers.get(RETRY_AFTER)?.to_str().ok()?.trim().parse().ok()?;
    Some(Duration::from_secs(seconds))
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;

    /// Answers one request with exactly these bytes, and returns what was asked.
    async fn answering(answer: &'static str) -> (ApiClient, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = Url::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let asked = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = vec![0; 64 * 1024];
            let read = socket.read(&mut request).await.unwrap();
            socket.write_all(answer.as_bytes()).await.unwrap();
            socket.shutdown().await.unwrap();
            String::from_utf8_lossy(&request[..read]).into_owned()
        });
        (ApiClient::new(url, "0.1.0").unwrap(), asked)
    }

    fn pull_request() -> SyncPullRequest {
        serde_json::from_value(serde_json::json!({
            "envelope": {
                "protocolVersion": 1,
                "tillId": uuid(),
                "sentAt": "2026-12-24T10:00:00.000Z",
            },
            "health": { "appVersion": "0.1.0", "os": "linux", "unsentCount": 0 },
            "refreshOrderIds": [],
        }))
        .unwrap()
    }

    fn uuid() -> String {
        pos_types::ids::TillId::new().to_string()
    }

    async fn pull_error(answer: &'static str) -> CallError {
        let (client, _asked) = answering(answer).await;
        match client.pull("spt_secret", &pull_request()).await {
            Ok(_) => panic!("expected an error"),
            Err(error) => error,
        }
    }

    #[tokio::test]
    async fn only_our_error_body_is_a_refusal() {
        let ours = pull_error(
            "HTTP/1.1 403 Forbidden\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{\"error\":{\"code\":\"till_revoked\",\"message\":\"off\"}}",
        )
        .await;
        assert_eq!(ours.code(), Some("till_revoked"));
        let portal =
            pull_error("HTTP/1.1 403 Forbidden\r\nRetry-After: 9\r\nConnection: close\r\n\r\n<html>Log in</html>")
                .await;
        assert_eq!(portal.code(), None);
        assert_eq!(portal.retry_after(), Some(Duration::from_secs(9)));
    }

    #[tokio::test]
    async fn a_login_page_with_200_is_not_the_server() {
        let page =
            pull_error("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nConnection: close\r\n\r\n<html></html>").await;
        assert!(matches!(page, CallError::Unreachable { .. }));
    }

    #[tokio::test]
    async fn never_follows_a_redirect() {
        let moved =
            pull_error("HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:1/\r\nConnection: close\r\n\r\n").await;
        assert!(matches!(moved, CallError::Unreachable { reason, .. } if reason.contains("302")));
    }

    #[tokio::test]
    async fn the_token_goes_in_the_header_only_and_errors_never_name_it() {
        let (client, asked) =
            answering("HTTP/1.1 200 OK\r\nContent-Type: application/x-ndjson\r\nConnection: close\r\n\r\n{\"type\":\"start\"}\n{\"type\":\"x\"}\n{\"cut").await;
        let mut stream = client.pull("spt_secret", &pull_request()).await.unwrap();
        assert_eq!(stream.next_line().await.unwrap().unwrap()["type"], "start");
        assert_eq!(stream.next_line().await.unwrap().unwrap()["type"], "x");
        assert_eq!(stream.next_line().await, Ok(None));
        let asked = asked.await.unwrap();
        let first = asked.lines().next().unwrap();
        assert_eq!(first, "POST /api/v1/till/sync/pull HTTP/1.1");
        assert!(asked.to_lowercase().contains("authorization: bearer spt_secret"));
        assert!(asked.to_lowercase().contains("x-client-version: 0.1.0"));
    }

    /// Answers one request after another with these, and returns the client and the paths that were asked for.
    async fn answering_in_turn(answers: Vec<String>) -> (ApiClient, tokio::task::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = Url::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let asked = tokio::spawn(async move {
            let mut paths = Vec::new();
            for answer in answers {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut request = vec![0; 64 * 1024];
                let read = socket.read(&mut request).await.unwrap();
                socket.write_all(answer.as_bytes()).await.unwrap();
                socket.shutdown().await.unwrap();
                let request = String::from_utf8_lossy(&request[..read]).into_owned();
                paths.push(request.split(' ').nth(1).unwrap().to_owned());
            }
            paths
        });
        (ApiClient::new(url, "0.1.0").unwrap(), asked)
    }

    fn branding(logo: &str) -> String {
        format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{{\"name\":\"Ada\",\"logo\":{logo}}}"
        )
    }

    const LOGO: &str = r#"{"url":"/files/logo-1.png","mime":"image/png","width":300,"height":120}"#;

    // covers: spec 0008 AC-20
    #[tokio::test]
    async fn the_logo_comes_from_the_address_the_branding_names() {
        let file = "HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nConnection: close\r\n\r\nPNG".to_owned();
        let (client, asked) = answering_in_turn(vec![branding(LOGO), file]).await;
        let logo = client.logo().await.unwrap().unwrap();
        assert_eq!(
            (logo.mime.as_str(), logo.width, logo.height, logo.bytes.as_slice()),
            ("image/png", 300, 120, b"PNG".as_slice())
        );
        assert_eq!(asked.await.unwrap(), ["/api/v1/branding", "/files/logo-1.png"]);
    }

    #[tokio::test]
    async fn no_logo_is_not_an_error_but_a_missing_file_is() {
        let (client, _asked) = answering_in_turn(vec![branding("null")]).await;
        assert!(client.logo().await.unwrap().is_none());
        let gone = "HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n".to_owned();
        let (client, _asked) = answering_in_turn(vec![branding(LOGO), gone]).await;
        assert!(matches!(client.logo().await, Err(CallError::Unreachable { .. })));
    }

    #[tokio::test]
    async fn nobody_there() {
        let client = ApiClient::new(Url::parse("http://127.0.0.1:1").unwrap(), "0.1.0").unwrap();
        let error = client.pull("spt_secret", &pull_request()).await.err().unwrap();
        assert_eq!(error, CallError::unreachable("The server can't be reached"));
    }
}
