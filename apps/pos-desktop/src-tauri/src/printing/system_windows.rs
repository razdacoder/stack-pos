//! Windows: the print spooler, with the data type `RAW` so no driver changes our bytes.
#![allow(unsafe_code)]

use pos_types::InstalledPrinter;
use windows::Win32::Graphics::Printing::{
    AbortPrinter, ClosePrinter, DOC_INFO_1W, EndDocPrinter, EndPagePrinter, EnumPrintersW, GetDefaultPrinterW,
    GetPrinterW, OpenPrinterW, PRINTER_ATTRIBUTE_WORK_OFFLINE, PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL,
    PRINTER_HANDLE, PRINTER_INFO_2W, PRINTER_INFO_4W, PRINTER_STATUS_ERROR, PRINTER_STATUS_NOT_AVAILABLE,
    PRINTER_STATUS_OFFLINE, PRINTER_STATUS_PAUSED, StartDocPrinterW, StartPagePrinter, WritePrinter,
};
use windows::core::{Error, HSTRING, PCWSTR, PWSTR};

use super::{Installed, SystemPrinters};

const STOPPED: u32 =
    PRINTER_STATUS_PAUSED | PRINTER_STATUS_OFFLINE | PRINTER_STATUS_ERROR | PRINTER_STATUS_NOT_AVAILABLE;

impl SystemPrinters for Installed {
    fn list(&self) -> Result<Vec<InstalledPrinter>, String> {
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        let mut count = 0;
        let buffer = sized(|buffer, needed| {
            // SAFETY: the buffer and both numbers outlive the call.
            unsafe { EnumPrintersW(flags, PCWSTR::null(), 4, buffer, needed, &raw mut count) }
        })
        .map_err(|error| format!("EnumPrinters: {error}"))?;
        let default = default_printer();
        // SAFETY: on success the spooler wrote `count` records of level 4 at the start of the buffer.
        let found = unsafe { std::slice::from_raw_parts(buffer.as_ptr().cast::<PRINTER_INFO_4W>(), count as usize) };
        Ok(found
            .iter()
            // SAFETY: the name points into the buffer, which is still here.
            .filter_map(|one| unsafe { one.pPrinterName.to_string() }.ok())
            .map(|name| InstalledPrinter {
                is_default: default.as_ref() == Some(&name),
                name,
            })
            .collect())
    }

    fn is_ready(&self, name: &str) -> bool {
        let Ok(printer) = Printer::open(name) else { return false };
        // SAFETY: the handle is open, and the buffer and number outlive the call.
        let Ok(buffer) = sized(|buffer, needed| unsafe { GetPrinterW(printer.0, 2, buffer, needed) }) else {
            return false;
        };
        // SAFETY: on success the buffer starts with one record of level 2.
        let about = unsafe { &*buffer.as_ptr().cast::<PRINTER_INFO_2W>() };
        about.Status & STOPPED == 0 && about.Attributes & PRINTER_ATTRIBUTE_WORK_OFFLINE == 0
    }

    fn send(&self, name: &str, bytes: &[u8]) -> Result<(), String> {
        let printer = Printer::open(name).map_err(|error| format!("OpenPrinter: {error}"))?;
        let sent = printer.send(bytes);
        if sent.is_err() {
            // SAFETY: the handle is open. Drops what the spooler already has of this job.
            let _ = unsafe { AbortPrinter(printer.0) };
        }
        sent.map_err(|(step, error)| format!("{step}: {error}"))
    }
}

/// An open printer, closed when it goes.
struct Printer(PRINTER_HANDLE);

impl Printer {
    fn open(name: &str) -> windows::core::Result<Printer> {
        let mut handle = PRINTER_HANDLE::default();
        // SAFETY: the name and the handle outlive the call.
        unsafe { OpenPrinterW(&HSTRING::from(name), &raw mut handle, None) }?;
        Ok(Printer(handle))
    }

    fn send(&self, bytes: &[u8]) -> Result<(), (&'static str, Error)> {
        let mut title: Vec<u16> = "Stackpos\0".encode_utf16().collect();
        let mut kind: Vec<u16> = "RAW\0".encode_utf16().collect();
        let about = DOC_INFO_1W {
            pDocName: PWSTR(title.as_mut_ptr()),
            pOutputFile: PWSTR::null(),
            pDatatype: PWSTR(kind.as_mut_ptr()),
        };
        // SAFETY: the handle is open, and `about` and the texts it names outlive the call.
        if unsafe { StartDocPrinterW(self.0, 1, &raw const about) } == 0 {
            return Err(("StartDocPrinter", Error::from_thread()));
        }
        let checked = |step, ok: windows::core::BOOL| ok.ok().map_err(|error| (step, error));
        // SAFETY: the handle is open and has a started document.
        checked("StartPagePrinter", unsafe { StartPagePrinter(self.0) })?;
        let mut left = bytes;
        while !left.is_empty() {
            let (length, mut written) = (u32::try_from(left.len()).unwrap_or(u32::MAX), 0);
            // SAFETY: `left` holds at least `length` bytes, and `written` outlives the call.
            let ok = unsafe { WritePrinter(self.0, left.as_ptr().cast(), length, &raw mut written) };
            checked("WritePrinter", ok)?;
            if written == 0 {
                return Err(("WritePrinter", Error::from_thread()));
            }
            left = &left[written as usize..];
        }
        // SAFETY: the handle is open and has a started page.
        checked("EndPagePrinter", unsafe { EndPagePrinter(self.0) })?;
        // SAFETY: the handle is open and has a started document.
        checked("EndDocPrinter", unsafe { EndDocPrinter(self.0) })
    }
}

impl Drop for Printer {
    fn drop(&mut self) {
        // SAFETY: the handle is open and not used after this.
        let _ = unsafe { ClosePrinter(self.0) };
    }
}

/// Asks once how much room an answer needs, then asks again with it. `u64` keeps the records in it aligned.
fn sized(
    mut ask: impl FnMut(Option<&mut [u8]>, &mut u32) -> windows::core::Result<()>,
) -> windows::core::Result<Vec<u64>> {
    let mut needed = 0;
    let first = ask(None, &mut needed);
    if needed == 0 {
        return first.map(|()| vec![0; 1]);
    }
    let mut buffer = vec![0_u64; needed.div_ceil(8) as usize];
    // SAFETY: the same memory, seen as bytes; every byte is a valid one.
    let bytes = unsafe { std::slice::from_raw_parts_mut(buffer.as_mut_ptr().cast::<u8>(), buffer.len() * 8) };
    ask(Some(bytes), &mut needed)?;
    Ok(buffer)
}

fn default_printer() -> Option<String> {
    let mut name = [0_u16; 512];
    let mut length = name.len() as u32;
    // SAFETY: the buffer and its length outlive the call.
    unsafe { GetDefaultPrinterW(Some(PWSTR(name.as_mut_ptr())), &raw mut length) }
        .ok()
        .ok()?;
    String::from_utf16(name.split(|unit| *unit == 0).next()?).ok()
}
