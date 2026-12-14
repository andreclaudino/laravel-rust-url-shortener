mod handlers;
mod worker;

use std::sync::Arc;

use axum::middleware;
use axum::routing::get;
use axum::Router;
use sqlx::postgres::{PgPool, PgPoolOptions};

use handlers::{
    admin_auth, admin_css, admin_js, admin_page, health, links_destroy, links_index, links_show,
    links_store, links_update, not_found, redirect, root_redirect, settings_show, settings_update,
    stats_overview,
};

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub redis: redis::aio::ConnectionManager,
    pub admin_token: Arc<String>,
}

struct Config {
    database_url: String,
    redis_url: String,
    admin_token: String,
    host: String,
    port: u16,
    max_connections: u32,
}

impl Config {
    fn from_env() -> anyhow::Result<Self> {
        Ok(Self {
            database_url: std::env::var("DATABASE_URL")
                .map_err(|_| anyhow::anyhow!("DATABASE_URL is required"))?,
            redis_url: std::env::var("REDIS_URL")
                .unwrap_or_else(|_| "redis://127.0.0.1:6379".to_string()),
            admin_token: std::env::var("ADMIN_TOKEN")
                .map_err(|_| anyhow::anyhow!("ADMIN_TOKEN is required"))?,
            host: std::env::var("SERVER_HOST").unwrap_or_else(|_| "0.0.0.0".to_string()),
            port: std::env::var("SERVER_PORT")
                .ok()
                .and_then(|value| value.parse().ok())
                .unwrap_or(8080),
            max_connections: std::env::var("DB_MAX_CONNECTIONS")
                .ok()
                .and_then(|value| value.parse().ok())
                .unwrap_or(10),
        })
    }

    async fn state(&self) -> anyhow::Result<AppState> {
        let pool = PgPoolOptions::new()
            .max_connections(self.max_connections)
            .connect(&self.database_url)
            .await?;
        let client = redis::Client::open(self.redis_url.as_str())?;
        let redis = redis::aio::ConnectionManager::new(client).await?;

        Ok(AppState {
            pool,
            redis,
            admin_token: Arc::new(self.admin_token.clone()),
        })
    }
}

pub fn router(state: AppState) -> Router {
    let admin_routes = Router::new()
        .route("/links", get(links_index).post(links_store))
        .route(
            "/links/{id}",
            get(links_show).put(links_update).patch(links_update).delete(links_destroy),
        )
        .route("/stats/overview", get(stats_overview))
        .route("/settings", get(settings_show).put(settings_update))
        .layer(middleware::from_fn_with_state(state.clone(), admin_auth));

    Router::new()
        .route("/up", get(health))
        .route("/", get(root_redirect))
        .route("/admin", get(admin_page))
        .route("/admin/links", get(admin_page))
        .route("/admin/settings", get(admin_page))
        .route("/admin-ui/admin.js", get(admin_js))
        .route("/admin-ui/admin.css", get(admin_css))
        .nest("/api/admin", admin_routes)
        .route("/{code}", get(redirect))
        .fallback(not_found)
        .with_state(state)
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    let config = Config::from_env()?;

    match std::env::args().nth(1).as_deref() {
        Some("worker") => {
            let state = config.state().await?;
            worker::run(state).await
        }
        Some("seed") => {
            let state = config.state().await?;
            sqlx::migrate!("./migrations").run(&state.pool).await?;
            worker::seed(&state.pool).await
        }
        _ => {
            let state = config.state().await?;
            sqlx::migrate!("./migrations").run(&state.pool).await?;

            let listener = tokio::net::TcpListener::bind((config.host.as_str(), config.port)).await?;
            eprintln!("linkshort-axum listening on {}:{}", config.host, config.port);

            axum::serve(listener, router(state))
                .with_graceful_shutdown(shutdown_signal())
                .await?;

            Ok(())
        }
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut signal) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            signal.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}

#[cfg(test)]
mod tests {
    use super::handlers::{is_valid_http_url, is_valid_slug};

    #[test]
    fn accepts_http_and_https_urls_only() {
        assert!(is_valid_http_url("https://example.com/landing"));
        assert!(is_valid_http_url("http://example.com"));
        assert!(!is_valid_http_url("ftp://example.com"));
        assert!(!is_valid_http_url("not-a-url"));
        assert!(!is_valid_http_url("https://"));
    }

    #[test]
    fn accepts_alpha_dash_codes() {
        assert!(is_valid_slug("launch_2026"));
        assert!(is_valid_slug("abc-123"));
        assert!(!is_valid_slug("Bad Code!"));
        assert!(!is_valid_slug("acentuação"));
    }
}
