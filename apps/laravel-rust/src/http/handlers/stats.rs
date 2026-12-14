use laravel::db;
use laravel::prelude::*;
use serde::Serialize;
use serde_json::{Value, json};

use crate::models::Link;

#[derive(db::FromRow, Serialize)]
struct DayClicks {
    day: String,
    clicks: i64,
}

#[derive(db::FromRow, Serialize)]
struct TopLink {
    id: i64,
    code: String,
    target_url: String,
    clicks: i64,
}

#[derive(db::FromRow, Serialize)]
struct TopReferrer {
    referrer: String,
    clicks: i64,
}

pub async fn overview() -> laravel::Result<Json<Value>> {
    let links = Link::query().count().await? as i64;
    let active_links = Link::query().filter(Link::is_active.eq(true)).count().await? as i64;

    let clicks = db::query!("SELECT COUNT(*) FROM click_events")
        .scalar::<i64>()
        .await?
        .unwrap_or(0);

    let clicks_today = db::query!(
        "SELECT COUNT(*) FROM click_events WHERE clicked_at >= date_trunc('day', now())"
    )
    .scalar::<i64>()
    .await?
    .unwrap_or(0);

    let clicks_per_day = db::query!(
        "SELECT to_char(clicked_at, 'YYYY-MM-DD') AS day, COUNT(*) AS clicks
         FROM click_events
         WHERE clicked_at >= now() - interval '14 days'
         GROUP BY 1
         ORDER BY 1"
    )
    .select_as::<DayClicks>()
    .await?;

    let top_links = db::query!(
        "SELECT l.id, l.code, l.target_url, COUNT(c.id) AS clicks
         FROM links l
         JOIN click_events c ON c.link_id = l.id
         GROUP BY l.id, l.code, l.target_url
         ORDER BY clicks DESC, l.id ASC
         LIMIT 5"
    )
    .select_as::<TopLink>()
    .await?;

    let top_referrers = db::query!(
        "SELECT COALESCE(NULLIF(referrer, ''), 'direct') AS referrer, COUNT(*) AS clicks
         FROM click_events
         GROUP BY 1
         ORDER BY clicks DESC, referrer ASC
         LIMIT 5"
    )
    .select_as::<TopReferrer>()
    .await?;

    Ok(Json(json!({
        "totals": {
            "links": links,
            "active_links": active_links,
            "clicks": clicks,
            "clicks_today": clicks_today,
        },
        "clicks_per_day": clicks_per_day,
        "top_links": top_links,
        "top_referrers": top_referrers,
    })))
}
