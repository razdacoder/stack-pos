//! A network printer that prints nothing: it reads the bytes back into pulses, pictures and cuts (spec 0010, AC-19).
//! Used by the app's own tests too, so it depends on nothing but the `printing` crate.

use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use printing::read_back::{Seen, next};

/// How the printer is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mood {
    Fine,
    /// Prints, but answers no question.
    Silent,
    NoPaper,
    CoverOpen,
    /// Something else is wrong, such as a jammed cutter.
    Faulty,
    /// The paper ends halfway through the next receipt.
    RunsOut,
    /// Answers how it is, then stops taking bytes.
    Hangs,
}

struct State {
    mood: Mood,
    seen: Vec<Seen>,
    /// Everything it was sent, as it came.
    raw: Vec<u8>,
}

#[derive(Clone)]
pub struct FakePrinter {
    pub port: u16,
    state: Arc<Mutex<State>>,
}

impl FakePrinter {
    /// Listens until the test process ends.
    pub fn start(mood: Mood) -> FakePrinter {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let printer = FakePrinter {
            port: listener.local_addr().unwrap().port(),
            state: Arc::new(Mutex::new(State {
                mood,
                seen: Vec::new(),
                raw: Vec::new(),
            })),
        };
        let own = printer.clone();
        thread::spawn(move || {
            // One at a time, like a real one.
            for stream in listener.incoming().flatten() {
                own.serve(stream);
            }
        });
        printer
    }

    pub fn set(&self, mood: Mood) {
        self.state.lock().unwrap().mood = mood;
    }

    /// What it was told to do so far, without the questions and settings.
    pub fn done(&self) -> Vec<Seen> {
        let state = self.state.lock().unwrap();
        let counts = |one: &&Seen| !matches!(one, Seen::Reset | Seen::AskNow(_) | Seen::AskInTurn | Seen::Setting);
        state.seen.iter().filter(counts).cloned().collect()
    }

    /// The same as short words, with the questions left out and pictures joined.
    pub fn words(&self) -> Vec<&'static str> {
        let mut words: Vec<&'static str> = Vec::new();
        for one in self.done() {
            let word = match one {
                Seen::Pulse(_) => "pulse",
                Seen::Picture(_) => "picture",
                Seen::Cut => "cut",
                Seen::Feed(_) => "feed",
                Seen::Clear => "clear",
                _ => "other",
            };
            if word != "picture" || words.last() != Some(&"picture") {
                words.push(word);
            }
        }
        words
    }

    pub fn raw(&self) -> Vec<u8> {
        self.state.lock().unwrap().raw.clone()
    }

    pub fn forget(&self) {
        let mut state = self.state.lock().unwrap();
        state.seen.clear();
        state.raw.clear();
    }

    /// Waits until it did this many cuts, and returns the words.
    pub fn after_cuts(&self, cuts: usize) -> Vec<&'static str> {
        let started = Instant::now();
        loop {
            let words = self.words();
            if words.iter().filter(|word| **word == "cut").count() >= cuts
                || started.elapsed() > Duration::from_secs(20)
            {
                return words;
            }
            thread::sleep(Duration::from_millis(20));
        }
    }

    fn serve(&self, mut stream: TcpStream) {
        stream.set_read_timeout(Some(Duration::from_millis(50))).unwrap();
        let mut waiting: Vec<u8> = Vec::new();
        let mut buffer = [0; 4096];
        let mut started = false;
        loop {
            if started && self.state.lock().unwrap().mood == Mood::Hangs {
                // Holds the line and reads nothing more, for longer than the till waits.
                thread::sleep(Duration::from_secs(2));
                return;
            }
            match stream.read(&mut buffer) {
                Ok(0) => return,
                Ok(read) => waiting.extend(&buffer[..read]),
                Err(error) if matches!(error.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => continue,
                Err(_) => return,
            }
            while let Some((seen, length)) = next(&waiting) {
                let mut state = self.state.lock().unwrap();
                if let Some(answer) = answer(&seen, state.mood) {
                    let _ = stream.write_all(&[answer]);
                }
                started |= matches!(seen, Seen::Picture(_) | Seen::Line(_));
                if started && state.mood == Mood::RunsOut {
                    state.mood = Mood::NoPaper;
                }
                state.raw.extend(waiting.drain(..length));
                state.seen.push(seen);
            }
        }
    }
}

/// What a real printer answers, bit by bit.
fn answer(question: &Seen, mood: Mood) -> Option<u8> {
    match (question, mood) {
        (_, Mood::Silent) => None,
        (Seen::AskNow(2), Mood::NoPaper) => Some(0x32),
        (Seen::AskNow(2), Mood::CoverOpen) => Some(0x16),
        (Seen::AskNow(2), Mood::Faulty) => Some(0x52),
        (Seen::AskNow(4), Mood::NoPaper) => Some(0x72),
        (Seen::AskNow(_), _) => Some(0x12),
        // In its turn, so never while something holds up the print.
        (Seen::AskInTurn, Mood::Fine) => Some(0),
        _ => None,
    }
}
