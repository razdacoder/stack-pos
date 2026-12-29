//! Linux and macOS: CUPS, through its own commands, so the app links no library that a computer may lack.

use std::io::{ErrorKind, Read, Write};
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use pos_types::InstalledPrinter;

use super::{Installed, SystemPrinters};

const PATIENCE: Duration = Duration::from_secs(10);

impl SystemPrinters for Installed {
    fn list(&self) -> Result<Vec<InstalledPrinter>, String> {
        let names = match run("lpstat", &["-e"], &[]) {
            Ok(names) => names,
            // A computer without CUPS has no printers, but may have a serial one.
            Err(Failed::NotInstalled) => return Ok(Vec::new()),
            Err(Failed::Said(what)) => return Err(what),
        };
        let default = run("lpstat", &["-d"], &[]).unwrap_or_default();
        Ok(printers(&names, &default))
    }

    fn is_ready(&self, name: &str) -> bool {
        // It fails for a printer that is not there.
        run("lpstat", &["-l", "-p", name], &[]).is_ok_and(|about| !is_stopped(&about))
    }

    fn send(&self, name: &str, bytes: &[u8]) -> Result<(), String> {
        match run("lp", &["-s", "-d", name, "-o", "raw", "-t", "Stackpos"], bytes) {
            Ok(_) => Ok(()),
            Err(Failed::NotInstalled) => Err("lp is not installed".to_owned()),
            Err(Failed::Said(what)) => Err(what),
        }
    }
}

fn printers(names: &str, default: &str) -> Vec<InstalledPrinter> {
    let default = default.split_once(": ").map(|(_, name)| name.trim());
    names
        .lines()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(|name| InstalledPrinter {
            is_default: default == Some(name),
            name: name.to_owned(),
        })
        .collect()
}

/// Reads `lpstat -l -p`: the first line tells the state, and `Alerts` the reasons.
fn is_stopped(about: &str) -> bool {
    about.lines().next().is_some_and(|line| line.contains("disabled"))
        || about
            .lines()
            .any(|line| line.trim_start().starts_with("Alerts:") && line.contains("offline"))
}

enum Failed {
    NotInstalled,
    Said(String),
}

/// Runs a command, gives it `input`, and returns what it wrote. Never waits longer than [`PATIENCE`].
fn run(command: &str, args: &[&str], input: &[u8]) -> Result<String, Failed> {
    let said = |error: std::io::Error| Failed::Said(format!("{command}: {error}"));
    let mut child = Command::new(command)
        .args(args)
        // The words we read must not depend on the shop's language.
        .env("LC_ALL", "C")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| match error.kind() {
            ErrorKind::NotFound => Failed::NotInstalled,
            _ => said(error),
        })?;
    let (stdin, stdout, stderr) = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    // Each pipe on a thread of its own, so a full one never holds up another.
    let (ended, out, err) = thread::scope(|scope| {
        scope.spawn(move || stdin.map(|mut pipe| pipe.write_all(input)));
        let out = scope.spawn(move || text(stdout));
        let err = scope.spawn(move || text(stderr));
        let ended = wait(&mut child);
        (ended, out.join().unwrap_or_default(), err.join().unwrap_or_default())
    });
    match ended.map_err(said)? {
        Some(true) => Ok(out),
        Some(false) => Err(Failed::Said(format!("{command}: {}", err.trim()))),
        None => Err(Failed::Said(format!("{command} did not answer"))),
    }
}

fn text(pipe: Option<impl Read>) -> String {
    let mut bytes = Vec::new();
    if let Some(mut pipe) = pipe {
        let _ = pipe.read_to_end(&mut bytes);
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

/// Whether it went well, or `None` when it took too long and was stopped.
fn wait(child: &mut Child) -> std::io::Result<Option<bool>> {
    let started = Instant::now();
    loop {
        if let Some(status) = child.try_wait()? {
            return Ok(Some(status.success()));
        }
        if started.elapsed() > PATIENCE {
            child.kill()?;
            child.wait()?;
            return Ok(None);
        }
        thread::sleep(Duration::from_millis(10));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_list_marks_the_default() {
        let found = printers("Till_Printer\nOffice\n", "system default destination: Office\n");
        let found: Vec<_> = found.iter().map(|one| (one.name.as_str(), one.is_default)).collect();
        assert_eq!(found, [("Till_Printer", false), ("Office", true)]);
        assert!(printers("", "no system default destination\n").is_empty());
    }

    #[test]
    fn a_paused_or_offline_printer_is_told_apart() {
        let idle = "printer T is idle.  enabled since Mon Dec 28 10:00:00 2026\n\tDescription: offline sales\n\tAlerts: none\n";
        let paused = "printer T disabled since Mon Dec 28 10:00:00 2026 -\n\treason unknown\n";
        let offline = "printer T is idle.  enabled since Mon Dec 28 10:00:00 2026\n\tAlerts: offline-report\n";
        assert_eq!([idle, paused, offline].map(is_stopped), [false, true, true]);
    }

    #[test]
    fn a_command_gets_its_input_and_its_failure_is_told() {
        let big = vec![b'x'; 300_000];
        assert!(matches!(run("cat", &[], &big), Ok(out) if out.len() == big.len()));
        assert!(matches!(run("false", &[], &big), Err(Failed::Said(_))));
        assert!(matches!(
            run("no-such-command-here", &[], &[]),
            Err(Failed::NotInstalled)
        ));
        assert!(!Installed.is_ready("no-such-printer-here"));
    }
}
