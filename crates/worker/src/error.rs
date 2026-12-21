//! Error body shared with Nest: `{ "error": { "code", "message", "details" } }`, built from the generated
//! `ErrorResponse` contract (spec 0002). 4xx = permanent (no retry) except 429; 5xx and 503 = retryable
//! (spec 0001, Worker contract).

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use pos_types::ErrorCode;
use pos_types::common::{ErrorBody, ErrorResponse};

/// The bearer token is missing or wrong.
pub const UNAUTHORIZED: ErrorCode = ErrorCode::from_static("unauthorized");
/// The worker is at its concurrency limit.
pub const OVERLOADED: ErrorCode = ErrorCode::from_static("overloaded");
/// The NDJSON header line is missing, too long, not JSON, or not a valid `JobHeader`.
pub const INVALID_JOB_HEADER: ErrorCode = ErrorCode::from_static("invalid_job_header");
/// The header's `jobType` differs from the path.
pub const JOB_TYPE_MISMATCH: ErrorCode = ErrorCode::from_static("job_type_mismatch");
/// No handler exists for this job type.
pub const UNKNOWN_JOB_TYPE: ErrorCode = ErrorCode::from_static("unknown_job_type");
/// No route matches the path.
pub const NOT_FOUND: ErrorCode = ErrorCode::from_static("not_found");
/// The path exists but not for this HTTP method.
pub const METHOD_NOT_ALLOWED: ErrorCode = ErrorCode::from_static("method_not_allowed");

#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub body: ErrorBody,
}

/// Messages can quote what the caller sent (a bad ID, a job type), so they are cut to this many bytes.
pub const MAX_MESSAGE_BYTES: usize = 512;

/// Cuts a message to `MAX_MESSAGE_BYTES` on a character boundary, marking the cut with an ellipsis.
fn bounded(mut message: String) -> String {
    if message.len() > MAX_MESSAGE_BYTES {
        let mut end = MAX_MESSAGE_BYTES - '…'.len_utf8();
        while !message.is_char_boundary(end) {
            end -= 1;
        }
        message.truncate(end);
        message.push('…');
    }
    message
}

impl ApiError {
    pub fn new(status: StatusCode, code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            status,
            body: ErrorBody {
                code,
                message: bounded(message.into()),
                details: None,
            },
        }
    }

    pub fn unauthorized() -> Self {
        Self::new(
            StatusCode::UNAUTHORIZED,
            UNAUTHORIZED,
            "missing or invalid bearer token",
        )
    }

    pub fn overloaded() -> Self {
        Self::new(
            StatusCode::SERVICE_UNAVAILABLE,
            OVERLOADED,
            "worker is at its concurrency limit, retry later",
        )
    }

    pub fn invalid_header(message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, INVALID_JOB_HEADER, message)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(ErrorResponse { error: self.body })).into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_messages_are_kept_whole() {
        assert_eq!(bounded("bad header".to_owned()), "bad header");
    }

    #[test]
    fn long_messages_are_cut_on_a_char_boundary() {
        // A multi byte character straddles the cut point.
        let message = format!("{}é{}", "a".repeat(MAX_MESSAGE_BYTES - 4), "b".repeat(100));
        let cut = bounded(message);
        assert!(cut.len() <= MAX_MESSAGE_BYTES, "{}", cut.len());
        assert!(cut.ends_with('…'));
    }
}
