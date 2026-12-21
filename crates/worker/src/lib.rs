//! Stackpos worker: a stateless HTTP compute service on the internal network only.
//! It never touches a database (spec 0001 rule 1) and keeps nothing between requests (rule 3).

pub mod config;
pub mod error;

use std::sync::Arc;

use axum::{
    Json, Router,
    error_handling::HandleErrorLayer,
    extract::{Path, Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::Serialize;
use subtle::ConstantTimeEq;
use tower::{BoxError, ServiceBuilder};

use crate::{config::Config, error::ApiError};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Clone)]
pub struct AppState {
    token: Arc<str>,
}

#[derive(Serialize)]
struct Health {
    status: &'static str,
    version: &'static str,
}

/// `GET /healthz`: process up. Public, so the Compose healthcheck needs no secret.
async fn healthz() -> Json<Health> {
    Json(Health {
        status: "ok",
        version: VERSION,
    })
}

/// `POST /v1/run/{job_type}`: job types arrive with their features (exports, imports, PDFs).
async fn run_job(Path(job_type): Path<String>) -> Result<Response, ApiError> {
    Err(ApiError::new(
        StatusCode::NOT_FOUND,
        "unknown_job_type",
        format!("no job type named `{job_type}`"),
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
        .with_state(state)
}
