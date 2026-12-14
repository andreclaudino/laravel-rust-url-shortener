use std::collections::{BTreeMap, HashMap};

use axum::Json;
use axum::extract::{Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use chrono::{DateTime, Utc};
use rand::distr::{Alphanumeric, SampleString};
use redis::AsyncCommands;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::AppState;

const ADMIN_INDEX: &str = include_str!("../../admin-ui/index.html");
const ADMIN_JS: &str = include_str!("../../admin-ui/admin.js");
const ADMIN_CSS: &str = include_str!("../../admin-ui/admin.css");

// ---------- Errors ----------

pub struct ApiError {
    pub status: StatusCode,
    pub body: Value,
}

impl ApiError {
    fn new(status: u16, body: Value) -> Self {
        Self {
            status: StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR),
            body,
        }
    }

    pub fn message(status: u16, message: &str) -> Self {
        Self::new(status, json!({ "message": message }))
    }

    fn internal(error: impl std::fmt::Display) -> Self {
        eprintln!("internal error: {error}");
        Self::message(500, "Server Error")
    }

    fn validation(errors: BTreeMap<String, Vec<String>>) -> Self {
        let total: usize = errors.values().map(Vec::len).sum();
        let first = errors
            .values()
            .flat_map(|messages| messages.iter())
            .next()
            .cloned()
            .unwrap_or_default();
        let message = if total > 1 {
            format!("{first} (and {} more errors)", total - 1)
        } else {
            first
        };

        Self::new(422, json!({ "message": message, "errors": errors }))
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(self.body)).into_response()
    }
}

// ---------- Models ----------

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct LinkRow {
    pub id: i64,
    pub code: String,
    pub target_url: String,
    pub title: Option<String>,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct SettingRow {
    pub id: i64,
    pub site_title: String,
    pub redirect_status: i32,
    pub analytics_retention_days: i32,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ClickJob {
    pub link_id: i64,
    pub referrer: Option<String>,
    pub clicked_at: DateTime<Utc>,
}

#[derive(Serialize, Deserialize)]
struct CachedLink {
    id: i64,
    target_url: String,
}

#[derive(sqlx::FromRow, Serialize)]
struct DayClicks {
    day: String,
    clicks: i64,
}

#[derive(sqlx::FromRow, Serialize)]
struct TopLink {
    id: i64,
    code: String,
    target_url: String,
    clicks: i64,
}

#[derive(sqlx::FromRow, Serialize)]
struct TopReferrer {
    referrer: String,
    clicks: i64,
}

// ---------- Validation ----------

pub fn is_valid_http_url(value: &str) -> bool {
    match url::Url::parse(value) {
        Ok(url) => matches!(url.scheme(), "http" | "https") && url.host_str().is_some(),
        Err(_) => false,
    }
}

pub fn is_valid_slug(value: &str) -> bool {
    !value.is_empty()
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn push_error(errors: &mut BTreeMap<String, Vec<String>>, field: &str, message: String) {
    errors.entry(field.to_string()).or_default().push(message);
}

fn required_error(errors: &mut BTreeMap<String, Vec<String>>, field: &str, label: &str) {
    push_error(errors, field, format!("The {label} field is required."));
}

fn validate_target_url(
    value: Option<&Value>,
    errors: &mut BTreeMap<String, Vec<String>>,
    required: bool,
) -> Option<String> {
    let Some(raw) = value else {
        if required {
            required_error(errors, "target_url", "target url");
        }
        return None;
    };

    let Some(text) = raw.as_str().map(str::trim).filter(|text| !text.is_empty()) else {
        if required {
            required_error(errors, "target_url", "target url");
        }
        return None;
    };

    if text.chars().count() > 2048 {
        push_error(
            errors,
            "target_url",
            "The target url field must not be greater than 2048 characters.".to_string(),
        );
    } else if !is_valid_http_url(text) {
        push_error(
            errors,
            "target_url",
            "The target url field must be a valid URL.".to_string(),
        );
    }

    Some(text.to_string())
}

fn validate_title(value: Option<&Value>, errors: &mut BTreeMap<String, Vec<String>>) -> Option<Option<String>> {
    let Some(raw) = value else {
        return None;
    };

    if raw.is_null() {
        return Some(None);
    }

    let Some(text) = raw.as_str() else {
        push_error(errors, "title", "The title field must be a string.".to_string());
        return None;
    };

    if text.chars().count() > 255 {
        push_error(
            errors,
            "title",
            "The title field must not be greater than 255 characters.".to_string(),
        );
    }

    let trimmed = text.trim();
    Some(if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    })
}

async fn validate_code(
    value: Option<&Value>,
    errors: &mut BTreeMap<String, Vec<String>>,
    state: &AppState,
) -> Result<Option<String>, ApiError> {
    let Some(raw) = value else {
        return Ok(None);
    };
    if raw.is_null() {
        return Ok(None);
    }
    let Some(text) = raw.as_str().map(str::trim).filter(|text| !text.is_empty()) else {
        return Ok(None);
    };

    let code = text.to_lowercase();
    let length = code.chars().count();

    if length < 3 {
        push_error(
            errors,
            "code",
            "The code field must be at least 3 characters.".to_string(),
        );
        return Ok(None);
    }
    if length > 64 {
        push_error(
            errors,
            "code",
            "The code field must not be greater than 64 characters.".to_string(),
        );
        return Ok(None);
    }
    if !is_valid_slug(&code) {
        push_error(
            errors,
            "code",
            "The code field must only contain letters, numbers, dashes, and underscores.".to_string(),
        );
        return Ok(None);
    }

    if errors.is_empty() {
        let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM links WHERE code = $1)")
            .bind(&code)
            .fetch_one(&state.pool)
            .await
            .map_err(ApiError::internal)?;

        if exists {
            push_error(
                errors,
                "code",
                "The code field has already been taken.".to_string(),
            );
            return Ok(None);
        }
    }

    Ok(Some(code))
}

// ---------- Auth middleware ----------

pub async fn admin_auth(State(state): State<AppState>, request: Request, next: Next) -> Response {
    let header_token = request
        .headers()
        .get("x-admin-token")
        .and_then(|value| value.to_str().ok());
    let bearer = request
        .headers()
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "));
    let provided = header_token.or(bearer).unwrap_or("");

    if provided.is_empty() || provided != state.admin_token.as_str() {
        return ApiError::message(401, "Unauthenticated.").into_response();
    }

    next.run(request).await
}

// ---------- Static / health ----------

pub async fn health() -> &'static str {
    "OK"
}

pub async fn root_redirect() -> Response {
    let mut response = Response::new(axum::body::Body::empty());
    *response.status_mut() = StatusCode::FOUND;
    response
        .headers_mut()
        .insert(header::LOCATION, HeaderValue::from_static("/admin"));
    response
}

pub async fn admin_page() -> Response {
    let html = ADMIN_INDEX.replace(
        "window.__STACK_LABEL__ = window.__STACK_LABEL__ || 'URL shortener';",
        "window.__STACK_LABEL__ = 'Axum 0.8 · SQLx';",
    );
    (
        [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
        html,
    )
        .into_response()
}

pub async fn admin_js() -> Response {
    (
        [(header::CONTENT_TYPE, "text/javascript; charset=utf-8")],
        ADMIN_JS,
    )
        .into_response()
}

pub async fn admin_css() -> Response {
    ([(header::CONTENT_TYPE, "text/css; charset=utf-8")], ADMIN_CSS).into_response()
}

pub async fn not_found() -> ApiError {
    ApiError::message(404, "Not Found")
}

// ---------- Links API ----------

pub async fn links_index(
    State(state): State<AppState>,
    Query(params): Query<HashMap<String, String>>,
) -> Result<Json<Value>, ApiError> {
    let page = params
        .get("page")
        .and_then(|value| value.parse::<i64>().ok())
        .filter(|value| *value >= 1)
        .unwrap_or(1);
    let per_page = params
        .get("per_page")
        .and_then(|value| value.parse::<i64>().ok())
        .unwrap_or(20)
        .clamp(1, 100);
    let search = params
        .get("search")
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty());
    let offset = (page - 1) * per_page;

    let (total, links) = match search {
        Some(term) => {
            let escaped = term
                .replace('\\', "\\\\")
                .replace('%', "\\%")
                .replace('_', "\\_");
            let like = format!("%{escaped}%");

            let total: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM links
                 WHERE code ILIKE $1 OR target_url ILIKE $1 OR title ILIKE $1",
            )
            .bind(&like)
            .fetch_one(&state.pool)
            .await
            .map_err(ApiError::internal)?;

            let links = sqlx::query_as::<_, LinkRow>(
                "SELECT id, code, target_url, title, is_active, created_at, updated_at
                 FROM links
                 WHERE code ILIKE $1 OR target_url ILIKE $1 OR title ILIKE $1
                 ORDER BY id DESC
                 LIMIT $2 OFFSET $3",
            )
            .bind(&like)
            .bind(per_page)
            .bind(offset)
            .fetch_all(&state.pool)
            .await
            .map_err(ApiError::internal)?;

            (total, links)
        }
        None => {
            let total: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM links")
                .fetch_one(&state.pool)
                .await
                .map_err(ApiError::internal)?;

            let links = sqlx::query_as::<_, LinkRow>(
                "SELECT id, code, target_url, title, is_active, created_at, updated_at
                 FROM links
                 ORDER BY id DESC
                 LIMIT $1 OFFSET $2",
            )
            .bind(per_page)
            .bind(offset)
            .fetch_all(&state.pool)
            .await
            .map_err(ApiError::internal)?;

            (total, links)
        }
    };

    let last_page = ((total + per_page - 1) / per_page).max(1);

    Ok(Json(json!({
        "data": links,
        "meta": {
            "current_page": page,
            "per_page": per_page,
            "last_page": last_page,
            "total": total,
        }
    })))
}

pub async fn links_show(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    let link = fetch_link(&state, id).await?.ok_or_else(|| ApiError::message(404, "Not Found"))?;

    Ok(Json(json!({ "data": link })))
}

pub async fn links_store(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Response, ApiError> {
    let mut errors = BTreeMap::new();

    let target_url = validate_target_url(body.get("target_url"), &mut errors, true).unwrap_or_default();
    let title = validate_title(body.get("title"), &mut errors).unwrap_or(None);
    let code = validate_code(body.get("code"), &mut errors, &state).await?;

    if !errors.is_empty() {
        return Err(ApiError::validation(errors));
    }

    let code = match code {
        Some(code) => code,
        None => generate_unique_code(&state).await?,
    };

    let link = sqlx::query_as::<_, LinkRow>(
        "INSERT INTO links (code, target_url, title, is_active)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id, code, target_url, title, is_active, created_at, updated_at",
    )
    .bind(&code)
    .bind(&target_url)
    .bind(&title)
    .fetch_one(&state.pool)
    .await
    .map_err(|error| {
        if let sqlx::Error::Database(db_error) = &error {
            if db_error.code().as_deref() == Some("23505") {
                let mut errors = BTreeMap::new();
                push_error(
                    &mut errors,
                    "code",
                    "The code field has already been taken.".to_string(),
                );
                return ApiError::validation(errors);
            }
        }
        ApiError::internal(error)
    })?;

    Ok((StatusCode::CREATED, Json(json!({ "data": link }))).into_response())
}

pub async fn links_update(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let existing = fetch_link(&state, id).await?.ok_or_else(|| ApiError::message(404, "Not Found"))?;
    let mut errors = BTreeMap::new();

    let target_url = if body.get("target_url").is_some() {
        validate_target_url(body.get("target_url"), &mut errors, true)
            .unwrap_or_else(|| existing.target_url.clone())
    } else {
        existing.target_url.clone()
    };

    let title = if body.get("title").is_some() {
        validate_title(body.get("title"), &mut errors).unwrap_or_else(|| existing.title.clone())
    } else {
        existing.title.clone()
    };

    let is_active = match body.get("is_active") {
        None => existing.is_active,
        Some(Value::Bool(value)) => *value,
        Some(_) => {
            push_error(
                &mut errors,
                "is_active",
                "The is active field must be true or false.".to_string(),
            );
            existing.is_active
        }
    };

    if !errors.is_empty() {
        return Err(ApiError::validation(errors));
    }

    let link = sqlx::query_as::<_, LinkRow>(
        "UPDATE links
         SET target_url = $1, title = $2, is_active = $3, updated_at = NOW()
         WHERE id = $4
         RETURNING id, code, target_url, title, is_active, created_at, updated_at",
    )
    .bind(&target_url)
    .bind(&title)
    .bind(is_active)
    .bind(id)
    .fetch_one(&state.pool)
    .await
    .map_err(ApiError::internal)?;

    let mut conn = state.redis.clone();
    let _: () = conn
        .del(format!("link:{}", existing.code))
        .await
        .map_err(ApiError::internal)?;

    Ok(Json(json!({ "data": link })))
}

pub async fn links_destroy(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let existing = fetch_link(&state, id).await?.ok_or_else(|| ApiError::message(404, "Not Found"))?;

    let mut conn = state.redis.clone();
    let _: () = conn
        .del(format!("link:{}", existing.code))
        .await
        .map_err(ApiError::internal)?;

    sqlx::query("DELETE FROM links WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(ApiError::internal)?;

    Ok(StatusCode::NO_CONTENT)
}

async fn fetch_link(state: &AppState, id: i64) -> Result<Option<LinkRow>, ApiError> {
    sqlx::query_as::<_, LinkRow>(
        "SELECT id, code, target_url, title, is_active, created_at, updated_at
         FROM links WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(ApiError::internal)
}

async fn generate_unique_code(state: &AppState) -> Result<String, ApiError> {
    for _ in 0..10 {
        let code = Alphanumeric.sample_string(&mut rand::rng(), 7).to_lowercase();
        let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM links WHERE code = $1)")
            .bind(&code)
            .fetch_one(&state.pool)
            .await
            .map_err(ApiError::internal)?;

        if !exists {
            return Ok(code);
        }
    }

    Err(ApiError::message(500, "Could not generate a unique code"))
}

// ---------- Stats API ----------

pub async fn stats_overview(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let totals: (i64, i64, i64, i64) = sqlx::query_as(
        "SELECT
            (SELECT COUNT(*) FROM links),
            (SELECT COUNT(*) FROM links WHERE is_active),
            (SELECT COUNT(*) FROM click_events),
            (SELECT COUNT(*) FROM click_events WHERE clicked_at >= date_trunc('day', now()))",
    )
    .fetch_one(&state.pool)
    .await
    .map_err(ApiError::internal)?;

    let clicks_per_day = sqlx::query_as::<_, DayClicks>(
        "SELECT to_char(clicked_at, 'YYYY-MM-DD') AS day, COUNT(*) AS clicks
         FROM click_events
         WHERE clicked_at >= now() - interval '14 days'
         GROUP BY 1
         ORDER BY 1",
    )
    .fetch_all(&state.pool)
    .await
    .map_err(ApiError::internal)?;

    let top_links = sqlx::query_as::<_, TopLink>(
        "SELECT l.id, l.code, l.target_url, COUNT(c.id) AS clicks
         FROM links l
         JOIN click_events c ON c.link_id = l.id
         GROUP BY l.id, l.code, l.target_url
         ORDER BY clicks DESC, l.id ASC
         LIMIT 5",
    )
    .fetch_all(&state.pool)
    .await
    .map_err(ApiError::internal)?;

    let top_referrers = sqlx::query_as::<_, TopReferrer>(
        "SELECT COALESCE(NULLIF(referrer, ''), 'direct') AS referrer, COUNT(*) AS clicks
         FROM click_events
         GROUP BY 1
         ORDER BY clicks DESC, referrer ASC
         LIMIT 5",
    )
    .fetch_all(&state.pool)
    .await
    .map_err(ApiError::internal)?;

    Ok(Json(json!({
        "totals": {
            "links": totals.0,
            "active_links": totals.1,
            "clicks": totals.2,
            "clicks_today": totals.3,
        },
        "clicks_per_day": clicks_per_day,
        "top_links": top_links,
        "top_referrers": top_referrers,
    })))
}

// ---------- Settings API ----------

pub async fn settings_show(State(state): State<AppState>) -> Result<Json<Value>, ApiError> {
    let setting = current_setting(&state).await?;

    Ok(Json(json!({ "data": setting })))
}

pub async fn settings_update(
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let mut errors = BTreeMap::new();

    let site_title = match body.get("site_title").and_then(Value::as_str).map(str::trim) {
        Some(value) if !value.is_empty() => {
            if value.chars().count() > 120 {
                push_error(
                    &mut errors,
                    "site_title",
                    "The site title field must not be greater than 120 characters.".to_string(),
                );
            }
            value.to_string()
        }
        _ => {
            required_error(&mut errors, "site_title", "site title");
            String::new()
        }
    };

    let redirect_status = match body.get("redirect_status") {
        Some(value) if matches!(value.as_i64(), Some(301 | 302)) => value.as_i64().unwrap(),
        Some(value) if value.is_null() => {
            required_error(&mut errors, "redirect_status", "redirect status");
            302
        }
        Some(_) => {
            push_error(
                &mut errors,
                "redirect_status",
                "The selected redirect status is invalid.".to_string(),
            );
            302
        }
        None => {
            required_error(&mut errors, "redirect_status", "redirect status");
            302
        }
    };

    let retention = match body.get("analytics_retention_days").and_then(Value::as_i64) {
        Some(value) if (1..=3650).contains(&value) => value,
        Some(value) if value < 1 => {
            push_error(
                &mut errors,
                "analytics_retention_days",
                "The analytics retention days field must be at least 1.".to_string(),
            );
            value
        }
        Some(_) => {
            push_error(
                &mut errors,
                "analytics_retention_days",
                "The analytics retention days field must not be greater than 3650.".to_string(),
            );
            3650
        }
        None => {
            required_error(
                &mut errors,
                "analytics_retention_days",
                "analytics retention days",
            );
            90
        }
    };

    if !errors.is_empty() {
        return Err(ApiError::validation(errors));
    }

    let current = current_setting(&state).await?;

    let setting = sqlx::query_as::<_, SettingRow>(
        "UPDATE settings
         SET site_title = $1, redirect_status = $2, analytics_retention_days = $3, updated_at = NOW()
         WHERE id = $4
         RETURNING id, site_title, redirect_status, analytics_retention_days, created_at, updated_at",
    )
    .bind(&site_title)
    .bind(redirect_status as i32)
    .bind(retention as i32)
    .bind(current.id)
    .fetch_one(&state.pool)
    .await
    .map_err(ApiError::internal)?;

    let mut conn = state.redis.clone();
    let _: () = conn
        .del("settings:redirect_status")
        .await
        .map_err(ApiError::internal)?;

    Ok(Json(json!({ "data": setting })))
}

async fn current_setting(state: &AppState) -> Result<SettingRow, ApiError> {
    if let Some(setting) = sqlx::query_as::<_, SettingRow>(
        "SELECT id, site_title, redirect_status, analytics_retention_days, created_at, updated_at
         FROM settings ORDER BY id LIMIT 1",
    )
    .fetch_optional(&state.pool)
    .await
    .map_err(ApiError::internal)?
    {
        return Ok(setting);
    }

    sqlx::query_as::<_, SettingRow>(
        "INSERT INTO settings (site_title, redirect_status, analytics_retention_days)
         VALUES ('LinkShort', 302, 90)
         RETURNING id, site_title, redirect_status, analytics_retention_days, created_at, updated_at",
    )
    .fetch_one(&state.pool)
    .await
    .map_err(ApiError::internal)
}

// ---------- Public redirect ----------

pub async fn redirect(
    State(state): State<AppState>,
    Path(code): Path<String>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let key = format!("link:{code}");
    let mut conn = state.redis.clone();
    let cached: Option<String> = conn.get(&key).await.map_err(ApiError::internal)?;

    let link = match cached {
        Some(raw) => serde_json::from_str::<CachedLink>(&raw).map_err(ApiError::internal)?,
        None => {
            let row: Option<(i64, String, bool)> = sqlx::query_as(
                "SELECT id, target_url, is_active FROM links WHERE code = $1",
            )
            .bind(&code)
            .fetch_optional(&state.pool)
            .await
            .map_err(ApiError::internal)?;

            let (id, target_url, is_active) =
                row.ok_or_else(|| ApiError::message(404, "Not Found"))?;

            if !is_active {
                return Err(ApiError::message(404, "Not Found"));
            }

            let link = CachedLink { id, target_url };
            let value = serde_json::to_string(&link).map_err(ApiError::internal)?;
            let _: () = conn
                .set_ex(&key, value, 600)
                .await
                .map_err(ApiError::internal)?;

            link
        }
    };

    let referrer = headers
        .get(header::REFERER)
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let job = ClickJob {
        link_id: link.id,
        referrer,
        clicked_at: Utc::now(),
    };
    let payload = serde_json::to_string(&job).map_err(ApiError::internal)?;
    let _: () = conn
        .lpush("clicks", payload)
        .await
        .map_err(ApiError::internal)?;

    let status = redirect_status(&mut conn, &state.pool).await?;
    let status_code = StatusCode::from_u16(if status == 301 { 301 } else { 302 }).unwrap();

    let mut response = Response::new(axum::body::Body::empty());
    *response.status_mut() = status_code;
    response.headers_mut().insert(
        header::LOCATION,
        HeaderValue::from_str(&link.target_url).map_err(ApiError::internal)?,
    );

    Ok(response)
}

async fn redirect_status(
    conn: &mut redis::aio::ConnectionManager,
    pool: &sqlx::PgPool,
) -> Result<i64, ApiError> {
    let cached: Option<String> = conn
        .get("settings:redirect_status")
        .await
        .map_err(ApiError::internal)?;

    if let Some(value) = cached {
        if let Ok(status) = value.parse::<i64>() {
            return Ok(status);
        }
    }

    let status: Option<i32> = sqlx::query_scalar(
        "SELECT redirect_status FROM settings ORDER BY id LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .map_err(ApiError::internal)?;

    let status = status.map(i64::from).unwrap_or(302);
    let _: () = conn
        .set_ex("settings:redirect_status", status.to_string(), 60)
        .await
        .map_err(ApiError::internal)?;

    Ok(status)
}
