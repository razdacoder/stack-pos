//! Reads and checks line one of a `POST /v1/run/{job_type}` NDJSON body (spec 0002, AC-11).

use axum::body::Body;
use http_body_util::BodyExt;
use pos_types::JobType;
use pos_types::worker::JobHeader;

use crate::error::ApiError;

/// Each NDJSON line is capped at 1 MiB (spec 0001, Worker contract).
pub const MAX_LINE_BYTES: usize = 1024 * 1024;

/// Reads bytes until the first newline, failing on an empty body or a line over the cap.
/// Returns the first line (BOM and trailing CR removed) and the bytes already read past it.
pub async fn read_first_line(mut body: Body) -> Result<(Vec<u8>, Vec<u8>, Body), ApiError> {
    let mut buffer: Vec<u8> = Vec::new();
    loop {
        if let Some(newline) = buffer.iter().position(|b| *b == b'\n') {
            // The newline may arrive in the same frame that pushed the line past the cap.
            if newline > MAX_LINE_BYTES {
                return Err(ApiError::invalid_header("the header line is longer than 1 MiB"));
            }
            let rest = buffer.split_off(newline + 1);
            buffer.truncate(newline);
            return Ok((clean(buffer), rest, body));
        }
        if buffer.len() > MAX_LINE_BYTES {
            return Err(ApiError::invalid_header("the header line is longer than 1 MiB"));
        }
        match body.frame().await {
            Some(Ok(frame)) => {
                if let Ok(data) = frame.into_data() {
                    buffer.extend_from_slice(&data);
                }
            }
            Some(Err(_)) => return Err(ApiError::invalid_header("the request body could not be read")),
            None => break,
        }
    }
    if buffer.len() > MAX_LINE_BYTES {
        return Err(ApiError::invalid_header("the header line is longer than 1 MiB"));
    }
    Ok((clean(buffer), Vec::new(), body))
}

fn clean(mut line: Vec<u8>) -> Vec<u8> {
    if line.ends_with(b"\r") {
        line.pop();
    }
    if line.starts_with(&[0xEF, 0xBB, 0xBF]) {
        line.drain(..3);
    }
    line
}

/// Checks the path job type, then parses the header and requires its `jobType` to match the path.
pub fn parse_header(path_job_type: &str, line: &[u8]) -> Result<JobHeader, ApiError> {
    let path_type = JobType::try_from(path_job_type.to_owned())
        .map_err(|_| ApiError::invalid_header(format!("`{path_job_type}` is not a valid job type")))?;
    if line.iter().all(u8::is_ascii_whitespace) {
        return Err(ApiError::invalid_header("the body has no header line"));
    }
    let header: JobHeader = serde_json::from_slice(line)
        .map_err(|e| ApiError::invalid_header(format!("the header line is not a valid JobHeader: {e}")))?;
    if header.job_type != path_type {
        return Err(ApiError::new(
            axum::http::StatusCode::BAD_REQUEST,
            crate::error::JOB_TYPE_MISMATCH,
            format!(
                "header jobType `{}` does not match the path `{path_type}`",
                header.job_type
            ),
        ));
    }
    Ok(header)
}
