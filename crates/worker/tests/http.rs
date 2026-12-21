use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use http_body_util::BodyExt;
use tower::ServiceExt;
use worker::{config::Config, router};

fn app() -> axum::Router {
    let token = "t".repeat(32);
    let config = Config::from_lookup(|key| (key == "WORKER_TOKEN").then(|| token.clone())).unwrap();
    router(&config)
}

#[tokio::test]
async fn healthz_is_public_and_reports_version() {
    let response = app()
        .oneshot(Request::get("/healthz").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let body: serde_json::Value =
        serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["status"], "ok");
    assert_eq!(body["version"], worker::VERSION);
}

#[tokio::test]
async fn job_routes_require_the_bearer_token() {
    let response = app()
        .oneshot(Request::post("/v1/run/export").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn unknown_job_type_is_a_permanent_404_with_the_error_shape() {
    let request = Request::post("/v1/run/nope")
        .header("authorization", format!("Bearer {}", "t".repeat(32)))
        .body(Body::empty())
        .unwrap();
    let response = app().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    let body: serde_json::Value =
        serde_json::from_slice(&response.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["error"]["code"], "unknown_job_type");
}
