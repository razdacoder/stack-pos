use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;
use worker::{VERSION, config::Config, router};

#[tokio::main]
async fn main() {
    // Local dev convenience only; production passes env through Compose.
    let _ = dotenvy::dotenv();

    tracing_subscriber::fmt()
        .json()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")))
        .init();

    let config = match Config::from_env() {
        Ok(config) => config,
        Err(errors) => {
            eprintln!("Invalid environment:\n{errors}");
            std::process::exit(1);
        }
    };

    let listener = TcpListener::bind(config.addr).await.unwrap_or_else(|error| {
        eprintln!("cannot bind {}: {error}", config.addr);
        std::process::exit(1);
    });
    tracing::info!(addr = %config.addr, version = VERSION, max_concurrency = config.max_concurrency, "worker listening");

    axum::serve(listener, router(&config))
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("server error");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut signal) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            signal.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = terminate => {} }
    tracing::info!("shutting down");
}
