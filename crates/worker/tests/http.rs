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

async fn run(path: &str, body: impl Into<Body>) -> (StatusCode, pos_types::common::ErrorResponse) {
    let request = Request::post(path)
        .header("authorization", format!("Bearer {}", "t".repeat(32)))
        .body(body.into())
        .unwrap();
    let response = app().oneshot(request).await.unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    // Every error body must deserialize into the generated contract type (spec 0002, AC-11).
    let body: pos_types::common::ErrorResponse = serde_json::from_slice(&bytes).unwrap();
    (status, body)
}

const JOB_ID: &str = "01890a5d-ac96-774b-bcce-b302099a8057";

#[tokio::test]
async fn valid_header_for_an_unknown_job_type_is_a_permanent_404() {
    let header = format!("{{\"jobId\":\"{JOB_ID}\",\"jobType\":\"nope\",\"params\":{{}}}}\n{{\"row\":1}}\n");
    let (status, body) = run("/v1/run/nope", header).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body.error.code.as_str(), "unknown_job_type");
}

#[tokio::test]
async fn a_bom_and_crlf_are_tolerated() {
    let header = format!("\u{feff}{{\"jobId\":\"{JOB_ID}\",\"jobType\":\"nope\",\"params\":{{}}}}\r\n");
    let (status, _) = run("/v1/run/nope", header).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn bad_headers_are_a_permanent_400() {
    let long = format!("{{\"pad\":\"{}\"}}\n", "x".repeat(job_header_cap() + 1));
    let cases: Vec<(&str, String)> = vec![
        ("/v1/run/nope", String::new()),
        ("/v1/run/nope", "not json\n".to_owned()),
        (
            "/v1/run/nope",
            format!("{{\"job_id\":\"{JOB_ID}\",\"job_type\":\"nope\",\"params\":{{}}}}\n"),
        ),
        (
            "/v1/run/nope",
            r#"{"jobId":"not-a-uuid","jobType":"nope","params":{}}"#.to_owned() + "\n",
        ),
        (
            "/v1/run/Bad-Type",
            format!("{{\"jobId\":\"{JOB_ID}\",\"jobType\":\"nope\",\"params\":{{}}}}\n"),
        ),
        ("/v1/run/nope", long),
    ];
    for (path, body) in cases {
        let preview: String = body.chars().take(60).collect();
        let (status, response) = run(path, body).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{path} {preview}");
        assert_eq!(response.error.code.as_str(), "invalid_job_header", "{path} {preview}");
    }
}

#[tokio::test]
async fn a_header_for_another_job_type_is_a_mismatch() {
    let header = format!("{{\"jobId\":\"{JOB_ID}\",\"jobType\":\"other\",\"params\":{{}}}}\n");
    let (status, body) = run("/v1/run/nope", header).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body.error.code.as_str(), "job_type_mismatch");
}

#[tokio::test]
async fn a_valid_header_one_byte_over_the_cap_is_rejected() {
    // A valid header padded past 1 MiB, newline included, arriving in one frame.
    let prefix = format!("{{\"jobId\":\"{JOB_ID}\",\"jobType\":\"nope\",\"params\":{{\"pad\":\"");
    let suffix = "\"}}";
    let pad = job_header_cap() + 1 - prefix.len() - suffix.len();
    let line = format!("{prefix}{}{suffix}", "x".repeat(pad));
    assert_eq!(line.len(), job_header_cap() + 1);
    let (status, body) = run("/v1/run/nope", format!("{line}\n")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body.error.code.as_str(), "invalid_job_header");
}

#[tokio::test]
async fn a_valid_header_exactly_at_the_cap_is_accepted() {
    let prefix = format!("{{\"jobId\":\"{JOB_ID}\",\"jobType\":\"nope\",\"params\":{{\"pad\":\"");
    let suffix = "\"}}";
    let pad = job_header_cap() - prefix.len() - suffix.len();
    let line = format!("{prefix}{}{suffix}", "x".repeat(pad));
    let (status, _) = run("/v1/run/nope", format!("{line}\n")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_header_without_a_trailing_newline_is_read() {
    // covers: AC-11 (a body that is only the header line, no newline at the end)
    let header = format!("{{\"jobId\":\"{JOB_ID}\",\"jobType\":\"nope\",\"params\":{{}}}}");
    let (status, body) = run("/v1/run/nope", header).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body.error.code.as_str(), "unknown_job_type");
}

#[tokio::test]
async fn an_oversized_body_with_no_newline_at_all_is_rejected() {
    // covers: AC-11 (the end of body branch of the 1 MiB cap)
    let (status, body) = run("/v1/run/nope", "x".repeat(job_header_cap() + 1)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body.error.code.as_str(), "invalid_job_header");
    assert!(body.error.message.contains("1 MiB"), "{}", body.error.message);
}

#[tokio::test]
async fn an_unknown_field_in_the_header_is_ignored() {
    // covers: AC-8, AC-11
    let header = format!("{{\"jobId\":\"{JOB_ID}\",\"jobType\":\"nope\",\"params\":{{\"a\":1}},\"newer\":true}}\n");
    let (status, _) = run("/v1/run/nope", header).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_wrong_token_gets_the_shared_error_body() {
    // covers: AC-11 (every error body is the generated ErrorResponse, the 401 included)
    let request = Request::post("/v1/run/nope")
        .header("authorization", format!("Bearer {}", "u".repeat(32)))
        .body(Body::empty())
        .unwrap();
    let response = app().oneshot(request).await.unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let body: pos_types::common::ErrorResponse = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(body.error.code.as_str(), "unauthorized");
}

fn job_header_cap() -> usize {
    worker::job_header::MAX_LINE_BYTES
}

async fn error_body(request: Request<Body>) -> (StatusCode, pos_types::common::ErrorResponse) {
    let response = app().oneshot(request).await.unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let body = serde_json::from_slice(&bytes)
        .unwrap_or_else(|e| panic!("{status}: body is not an ErrorResponse ({e}): {bytes:?}"));
    (status, body)
}

#[tokio::test]
async fn an_unknown_path_gets_the_shared_error_body() {
    // covers: AC-11 (every error body is the generated ErrorResponse)
    let (status, body) = error_body(Request::get("/nope").body(Body::empty()).unwrap()).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body.error.code.as_str(), "not_found");
}

#[tokio::test]
async fn a_wrong_method_gets_the_shared_error_body() {
    // covers: AC-11
    let request = Request::get("/v1/run/export")
        .header("authorization", format!("Bearer {}", "t".repeat(32)))
        .body(Body::empty())
        .unwrap();
    let (status, body) = error_body(request).await;
    assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED);
    assert_eq!(body.error.code.as_str(), "method_not_allowed");
}

#[tokio::test]
async fn error_messages_do_not_echo_a_huge_value_back() {
    // covers: AC-11 (a bad header near the cap must not come back as a megabyte response)
    let huge = "a".repeat(200_000);
    let cases = [
        format!("{{\"jobId\":\"{huge}\",\"jobType\":\"nope\",\"params\":{{}}}}\n"),
        format!("{{\"jobId\":\"{JOB_ID}\",\"jobType\":\"{huge}\",\"params\":{{}}}}\n"),
    ];
    for header in cases {
        let (status, body) = run("/v1/run/nope", header).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
        assert!(
            body.error.message.len() <= 1024,
            "{} byte message: {}...",
            body.error.message.len(),
            &body.error.message[..80]
        );
    }
}
