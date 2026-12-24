use std::sync::Arc;
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Mutex;
use tokio::task::JoinHandle;

/// What the network does to the requests that pass.
#[derive(Debug, Clone)]
pub enum Trouble {
    None,
    /// Nobody answers.
    Cut,
    /// The request arrives, its answer does not.
    LoseAnswers,
    /// Something else answers every request, like a hotel login page or a newer server.
    Answer(&'static str),
    /// Everything arrives, at this many bytes a second.
    Slow(usize),
    /// Any of the above, or a repeated, late or half answer, picked from this seed.
    Random(u64),
}

/// A connection to the server that can be told to fail. Each connection carries one request.
pub struct Network {
    pub url: String,
    trouble: Arc<Mutex<Trouble>>,
    task: JoinHandle<()>,
}

impl Network {
    pub async fn to(server: &str) -> Network {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let trouble = Arc::new(Mutex::new(Trouble::None));
        let upstream = server.trim_start_matches("http://").to_owned();
        let current = Arc::clone(&trouble);
        let task = tokio::spawn(async move {
            loop {
                let Ok((client, _)) = listener.accept().await else {
                    return;
                };
                let now = {
                    let mut trouble = current.lock().await;
                    if let Trouble::Random(state) = &mut *trouble {
                        *state = next_random(*state);
                    }
                    trouble.clone()
                };
                let upstream = upstream.clone();
                // A broken connection is what this is for.
                tokio::spawn(async move { drop(pass(client, &upstream, now).await) });
            }
        });
        Network { url, trouble, task }
    }

    pub async fn set(&self, trouble: Trouble) {
        *self.trouble.lock().await = trouble;
    }
}

impl Drop for Network {
    fn drop(&mut self) {
        self.task.abort();
    }
}

/// xorshift64: small, and the same everywhere for one seed.
fn next_random(mut state: u64) -> u64 {
    state = state.max(1);
    state ^= state << 13;
    state ^= state >> 7;
    state ^= state << 17;
    state
}

async fn pass(mut client: TcpStream, upstream: &str, trouble: Trouble) -> std::io::Result<()> {
    if matches!(trouble, Trouble::Cut) {
        return Ok(());
    }
    let request = read_request(&mut client).await?;
    match trouble {
        Trouble::None | Trouble::Cut => client.write_all(&ask(upstream, &request).await?).await,
        Trouble::LoseAnswers => ask(upstream, &request).await.map(drop),
        Trouble::Slow(rate) => slowly(client, upstream, &request, rate).await,
        Trouble::Answer(text) => client.write_all(text.as_bytes()).await,
        Trouble::Random(n) => match n % 8 {
            0 => Ok(()),
            1 => ask(upstream, &request).await.map(drop),
            // Sent twice, at the same moment.
            2 => {
                let (first, second) = tokio::join!(ask(upstream, &request), ask(upstream, &request));
                drop(first?);
                client.write_all(&second?).await
            }
            // Cut somewhere in the middle.
            3 => {
                let answer = ask(upstream, &request).await?;
                let at = usize::try_from(n >> 8).unwrap_or(0) % answer.len().max(1);
                client.write_all(&answer[..at]).await
            }
            4 => {
                tokio::time::sleep(Duration::from_millis((n >> 8) % 300)).await;
                client.write_all(&ask(upstream, &request).await?).await
            }
            _ => client.write_all(&ask(upstream, &request).await?).await,
        },
    }
}

/// One whole request, told to close its connection so the next one is a new throw of the dice.
async fn read_request(client: &mut TcpStream) -> std::io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    loop {
        let mut piece = [0; 16 * 1024];
        let read = client.read(&mut piece).await?;
        if read == 0 {
            return Err(std::io::ErrorKind::UnexpectedEof.into());
        }
        bytes.extend_from_slice(&piece[..read]);
        let Some(head_end) = bytes.windows(4).position(|w| w == b"\r\n\r\n") else {
            continue;
        };
        let head = String::from_utf8_lossy(&bytes[..head_end]).into_owned();
        let length: usize = head
            .lines()
            .filter_map(|line| line.split_once(':'))
            .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
            .and_then(|(_, value)| value.trim().parse().ok())
            .unwrap_or(0);
        if bytes.len() >= head_end + 4 + length {
            let mut request = format!("{head}\r\nConnection: close\r\n\r\n").into_bytes();
            request.extend_from_slice(&bytes[head_end + 4..]);
            return Ok(request);
        }
    }
}

/// Passes the answer on as it comes, never faster than the rate.
async fn slowly(mut client: TcpStream, upstream: &str, request: &[u8], rate: usize) -> std::io::Result<()> {
    let mut server = TcpStream::connect(upstream).await?;
    server.write_all(request).await?;
    let (started, mut sent) = (tokio::time::Instant::now(), 0);
    let mut piece = [0; 32 * 1024];
    loop {
        let read = server.read(&mut piece).await?;
        if read == 0 {
            return Ok(());
        }
        client.write_all(&piece[..read]).await?;
        sent += read;
        let due = Duration::from_micros(u64::try_from(sent * 1_000_000 / rate).unwrap());
        tokio::time::sleep_until(started + due).await;
    }
}

async fn ask(upstream: &str, request: &[u8]) -> std::io::Result<Vec<u8>> {
    let mut server = TcpStream::connect(upstream).await?;
    server.write_all(request).await?;
    let mut answer = Vec::new();
    server.read_to_end(&mut answer).await?;
    Ok(answer)
}
