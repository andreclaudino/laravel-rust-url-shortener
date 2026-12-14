use laravel::cache;
use laravel::prelude::*;
use serde::{Deserialize, Serialize};

use crate::jobs::RecordClick;
use crate::models::{Link, Setting};

#[derive(Clone, Serialize, Deserialize)]
struct CachedLink {
    id: i64,
    target_url: String,
}

pub async fn show(Params(code): Params<String>, request: Request) -> laravel::Result<Response> {
    let key = format!("link:{code}");
    let cached: Option<CachedLink> = cache::get(&key).await?;

    let link = match cached {
        Some(link) => link,
        None => {
            let found: Option<Link> = Link::query().filter(Link::code.eq(code.clone())).first().await?;
            let link = match found {
                Some(link) if link.is_active => link,
                _ => laravel::abort!(404),
            };

            let value = CachedLink {
                id: link.id,
                target_url: link.target_url.clone(),
            };
            cache::put(&key, &value, 10.minutes()).await?;

            value
        }
    };

    let referrer = request.header("referer").map(str::to_string);
    RecordClick {
        link_id: link.id,
        referrer,
        clicked_at: laravel::now().timestamp(),
    }
    .dispatch()
    .await?;

    let status = redirect_status().await?;

    let redirect = match status {
        301 => Redirect::to(&link.target_url).status(301),
        _ => Redirect::to(&link.target_url).status(302),
    };

    Ok(redirect.into_response())
}

async fn redirect_status() -> laravel::Result<i64> {
    cache::remember("settings:redirect_status", 60.seconds(), async || {
        let setting: Option<Setting> = Setting::query().order_by(Setting::id.asc()).first().await?;

        Ok(setting.map(|setting| setting.redirect_status).unwrap_or(302))
    })
    .await
}
