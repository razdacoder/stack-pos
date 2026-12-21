//! Stackpos worker: a stateless HTTP compute service on the internal network only.
//! It never touches a database (spec 0001 rule 1) and keeps nothing between requests (rule 3).

pub mod config;
pub mod error;
pub mod job_header;

use std::sync::Arc;

use axum::{
    Json, Router,
    body::Body,
    error_handling::HandleErrorLayer,
    extract::{Path, Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use pos_types::WorkerHealthStatus;
use pos_types::worker::WorkerHealth;
use subtle::ConstantTimeEq;
use tower::{BoxError, ServiceBuilder};

use crate::{config::Config, error::ApiError};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone)]
pub struct AppState {
    token: Arc<str>,
}

/// `GET /healthz`: process up. Public, so the Compose healthcheck needs no secret.
async fn healthz() -> Json<WorkerHealth> {
    Json(WorkerHealth {
        status: WorkerHealthStatus::Ok,
        version: VERSION.to_owned(),
    })
}

/// `POST /v1/run/{job_type}`: line one of the NDJSON body is a `JobHeader`. Job types arrive with their
/// features (exports, imports, PDFs), so every valid header is a 404 until then.
async fn run_job(Path(job_type): Path<String>, body: Body) -> Result<Response, ApiError> {
    if pos_types::JobType::try_from(job_type.clone()).is_err() {
        return Err(ApiError::invalid_header(format!(
            "`{job_type}` is not a valid job type"
        )));
    }
    let (line, _rest, _body) = job_header::read_first_line(body).await?;
    let header = job_header::parse_header(&job_type, &line)?;
    Err(ApiError::new(
        StatusCode::NOT_FOUND,
        error::UNKNOWN_JOB_TYPE,
        format!("no job type named `{}`", header.job_type),
    ))
}

async fn require_bearer(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let presented = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .unwrap_or("");
    if bool::from(presented.as_bytes().ct_eq(state.token.as_bytes())) {
        next.run(request).await
    } else {
        ApiError::unauthorized().into_response()
    }
}

async fn not_found() -> ApiError {
    ApiError::new(StatusCode::NOT_FOUND, error::NOT_FOUND, "no route for this path")
}

async fn method_not_allowed() -> ApiError {
    ApiError::new(
        StatusCode::METHOD_NOT_ALLOWED,
        error::METHOD_NOT_ALLOWED,
        "this path does not accept that method",
    )
}

async fn shed_error(_: BoxError) -> ApiError {
    ApiError::overloaded()
}

pub fn router(config: &Config) -> Router {
    let state = AppState {
        token: Arc::from(config.token.as_str()),
    };

    let jobs = Router::new()
        .route("/v1/run/{job_type}", post(run_job))
        .layer(
            ServiceBuilder::new()
                .layer(HandleErrorLayer::new(shed_error))
                .load_shed()
                .concurrency_limit(config.max_concurrency),
        )
        .route_layer(middleware::from_fn_with_state(state.clone(), require_bearer));

    Router::new()
        .route("/healthz", get(healthz))
        .merge(jobs)
        // Every error, routing ones included, uses the shared ErrorResponse shape (spec 0002, AC-11).
        .fallback(not_found)
        .method_not_allowed_fallback(method_not_allowed)
        .with_state(state)
}
