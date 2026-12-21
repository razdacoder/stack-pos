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

#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub body: ErrorBody,
}

impl ApiError {
    pub fn new(status: StatusCode, code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            status,
            body: ErrorBody {
                code,
                message: message.into(),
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
