//! Printers we talk to ourselves, over the network or a serial port. They can answer, so we ask how they are.

use std::io::{self, ErrorKind, Read, Write};
use std::net::{Shutdown, SocketAddr, TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};

use pos_types::tauri::PrintOutcome;
use printing::PrinterBytes;
use printing::escpos;
use serialport::SerialPort;

use super::Problem;

/// How long to wait for a printer.
#[derive(Debug, Clone, Copy)]
pub struct Waits {
    /// To connect over the network.
    pub connect: Duration,
    /// While a write makes no progress.
    pub write: Duration,
    /// For an answer about its state, which a printer gives at once or never.
    pub state: Duration,
    /// For the answer that comes once everything is printed.
    pub printed: Duration,
}

impl Waits {
    pub const REAL: Waits = Waits {
        connect: Duration::from_secs(3),
        write: Duration::from_secs(10),
        state: Duration::from_millis(500),
        printed: Duration::from_secs(15),
    };
}

/// A printer that just finished a job may refuse the next connection for a moment.
const BUSY_TRIES: Duration = Duration::from_secs(1);
/// After a failure we only try to be nice.
const LAST_WORDS: Duration = Duration::from_millis(500);

/// Bytes to a printer and back.
pub trait Wire: Read + Write {
    /// How long one read and one write may take.
    fn wait_at_most(&mut self, read: Duration, write: Duration) -> io::Result<()>;
    /// Lets go of the printer without losing what it did not read yet.
    fn finish(&mut self) {}
}

impl Wire for TcpStream {
    fn wait_at_most(&mut self, read: Duration, write: Duration) -> io::Result<()> {
        self.set_read_timeout(Some(read))?;
        self.set_write_timeout(Some(write))
    }

    /// Closing with an unread answer resets the connection, and a printer then drops what it still holds.
    fn finish(&mut self) {
        let end = Instant::now() + Duration::from_millis(100);
        let _ = self.shutdown(Shutdown::Write);
        let _ = self.set_read_timeout(Some(Duration::from_millis(100)));
        while Instant::now() < end && self.read(&mut [0; 64]).is_ok_and(|read| read > 0) {}
    }
}

impl Wire for Box<dyn SerialPort> {
    /// A serial port has one wait for both, so it is set before each use.
    fn wait_at_most(&mut self, read: Duration, _write: Duration) -> io::Result<()> {
        Ok(self.set_timeout(read)?)
    }
}

pub fn connect_network(host: &str, port: u16, waits: Waits) -> Result<Box<dyn Wire>, Problem> {
    let found = (host, port).to_socket_addrs().map_err(|_| Problem::Unreachable)?;
    // Checked again after the lookup: a name must not lead out of the shop.
    let found: Vec<SocketAddr> = found.filter(|to| sync_protocol::is_local_ip(to.ip())).collect();
    let started = Instant::now();
    loop {
        let mut refused = false;
        for to in &found {
            let left = waits.connect.saturating_sub(started.elapsed());
            if left.is_zero() {
                break;
            }
            match TcpStream::connect_timeout(to, left) {
                Ok(stream) => {
                    // Small questions must not wait for more bytes.
                    let _ = stream.set_nodelay(true);
                    return Ok(Box::new(stream));
                }
                Err(error) => refused |= error.kind() == ErrorKind::ConnectionRefused,
            }
        }
        if !refused || started.elapsed() >= BUSY_TRIES.min(waits.connect) {
            return Err(Problem::Unreachable);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

pub fn connect_serial(port: &str, baud: u32, waits: Waits) -> Result<Box<dyn Wire>, Problem> {
    let port = serialport::new(port, baud)
        .timeout(waits.write)
        .open()
        .map_err(|_| Problem::Unreachable)?;
    Ok(Box::new(port))
}

/// One job's talk with a printer.
pub struct Talk {
    wire: Box<dyn Wire>,
    waits: Waits,
}

impl Talk {
    pub fn new(wire: Box<dyn Wire>, waits: Waits) -> Talk {
        Talk { wire, waits }
    }

    /// Prints, and says whether the printer confirmed it.
    pub fn print(mut self, bytes: &PrinterBytes) -> Result<PrintOutcome, Problem> {
        let answers = self.check()?;
        let result = self.deliver(bytes, answers);
        if result.is_err() {
            // So the rest does not come out later. A printer that does not know this ignores it.
            self.waits.write = LAST_WORDS;
            let _ = self.send(escpos::CLEAR);
        }
        self.wire.finish();
        result
    }

    /// Opens the drawer. A printer in trouble gets no pulse: it could keep it and open the drawer later.
    pub fn pulse(mut self, pulse: &[u8]) -> Result<(), Problem> {
        self.check()?;
        self.send(pulse)?;
        self.wire.finish();
        Ok(())
    }

    fn deliver(&mut self, bytes: &PrinterBytes, answers: bool) -> Result<PrintOutcome, Problem> {
        self.send(&bytes.body)?;
        if answers {
            self.send(escpos::ASK_IN_TURN)?;
        }
        self.send(&bytes.end)?;
        if !answers {
            return Ok(PrintOutcome::Sent);
        }
        match self.answer(self.waits.printed, escpos::is_answer_in_turn) {
            Some(answer) if escpos::ran_out(answer) => Err(Problem::NoPaper),
            Some(_) => Ok(PrintOutcome::Printed),
            None => self.check().map(|_| PrintOutcome::Sent),
        }
    }

    /// Asks how the printer is. `false` when it does not answer, which says nothing about its state.
    fn check(&mut self) -> Result<bool, Problem> {
        self.forget_old_answers();
        let mut answered = false;
        for (question, trouble) in [
            (
                escpos::ASK_STATE,
                escpos::state_trouble as fn(u8) -> Option<escpos::Trouble>,
            ),
            (escpos::ASK_PAPER, escpos::paper_trouble),
        ] {
            self.send(question)?;
            if let Some(answer) = self.answer(self.waits.state, escpos::is_live_answer) {
                answered = true;
                if let Some(trouble) = trouble(answer) {
                    return Err(trouble.into());
                }
            }
        }
        Ok(answered)
    }

    /// Some printers report changes on their own, and an earlier program may have left an answer.
    fn forget_old_answers(&mut self) {
        let at_once = Duration::from_millis(1);
        if self.wire.wait_at_most(at_once, self.waits.write).is_ok() {
            let mut left = 64;
            while left > 0 && self.wire.read(&mut [0; 64]).is_ok_and(|read| read > 0) {
                left -= 1;
            }
        }
    }

    /// The first byte that is an answer to the question, within `wait`.
    fn answer(&mut self, wait: Duration, is_answer: fn(u8) -> bool) -> Option<u8> {
        let end = Instant::now() + wait;
        loop {
            let left = end
                .checked_duration_since(Instant::now())
                .filter(|left| !left.is_zero())?;
            self.wire.wait_at_most(left, self.waits.write).ok()?;
            let mut byte = [0];
            match self.wire.read(&mut byte) {
                // It hung up.
                Ok(0) => return None,
                Ok(_) if is_answer(byte[0]) => return Some(byte[0]),
                Ok(_) => {}
                Err(error) if is_pause(error.kind()) => {}
                Err(_) => return None,
            }
        }
    }

    fn send(&mut self, mut bytes: &[u8]) -> Result<(), Problem> {
        let gone = |_| Problem::Unreachable;
        self.wire
            .wait_at_most(self.waits.write, self.waits.write)
            .map_err(gone)?;
        while !bytes.is_empty() {
            match self.wire.write(bytes) {
                Ok(0) => return Err(Problem::Unreachable),
                Ok(sent) => bytes = &bytes[sent..],
                Err(error) if error.kind() == ErrorKind::Interrupted => {}
                // Also a wait that ran out: nothing moved for all that time.
                Err(_) => return Err(Problem::Unreachable),
            }
        }
        self.wire.flush().map_err(gone)
    }
}

/// Nothing came yet. Each system has its own word for it.
const fn is_pause(kind: ErrorKind) -> bool {
    matches!(
        kind,
        ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted
    )
}
