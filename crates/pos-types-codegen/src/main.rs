//! `cargo run -p pos-types-codegen`: regenerates crates/pos-types from the contracts schema (spec 0002).
//! `cargo run -p pos-types-codegen -- --schema <path> --stdout` reads another schema and prints the
//! formatted `generated.rs` instead of writing files (the spec 0004 module contract test uses it).

use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

fn rustfmt(source: &str, workspace: &Path) -> Result<String, String> {
    let mut child = Command::new("rustfmt")
        .args(["--edition", "2024", "--emit", "stdout"])
        .current_dir(workspace)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("could not start rustfmt: {e}"))?;
    child
        .stdin
        .take()
        .ok_or("rustfmt has no stdin")?
        .write_all(source.as_bytes())
        .map_err(|e| e.to_string())?;
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(format!("rustfmt failed: {}", String::from_utf8_lossy(&out.stderr)));
    }
    String::from_utf8(out.stdout).map_err(|e| e.to_string())
}

/// Writes `content` only when it differs, so cargo does not rebuild on an identical write.
fn write_if_changed(path: &Path, content: &str) -> Result<(), String> {
    if std::fs::read_to_string(path).ok().as_deref() == Some(content) {
        return Ok(());
    }
    std::fs::write(path, content).map_err(|e| format!("{}: {e}", path.display()))?;
    println!("pos-types-codegen: wrote {}", path.display());
    Ok(())
}

fn run() -> Result<(), String> {
    let workspace = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (schema_path, to_stdout) = match args.as_slice() {
        [] => (
            workspace.join("packages/contracts-schema/generated/contracts.schema.json"),
            false,
        ),
        [flag, path, out] if flag == "--schema" && out == "--stdout" => (PathBuf::from(path), true),
        _ => return Err("usage: pos-types-codegen [--schema <path> --stdout]".to_owned()),
    };
    let text = std::fs::read_to_string(&schema_path).map_err(|e| format!("{}: {e}", schema_path.display()))?;
    let document: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let output = pos_types_codegen::generate(&document)?;
    if to_stdout {
        print!("{}", rustfmt(&output.generated, &workspace)?);
        return Ok(());
    }
    let types = workspace.join("crates/pos-types");
    write_if_changed(
        &types.join("src/generated.rs"),
        &rustfmt(&output.generated, &workspace)?,
    )?;
    write_if_changed(&types.join("src/open.rs"), &rustfmt(&output.open, &workspace)?)?;
    write_if_changed(
        &types.join("tests/support/generated_dispatch.rs"),
        &rustfmt(&output.dispatch, &workspace)?,
    )?;
    Ok(())
}

fn main() {
    if let Err(message) = run() {
        eprintln!("pos-types-codegen: {message}");
        std::process::exit(1);
    }
}
