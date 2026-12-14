use laravel::cache;
use laravel::model::{create, update};
use laravel::prelude::*;
use serde_json::{Value, json};

use crate::models::Setting;

#[laravel::input]
#[validate(anyone)]
pub struct UpdateSettings {
    #[validate(required, max_length(120))]
    pub site_title: String,
    #[validate(required, min_value(301), max_value(302))]
    pub redirect_status: i64,
    #[validate(required, min_value(1), max_value(3650))]
    pub analytics_retention_days: i64,
}

pub async fn show() -> laravel::Result<Json<Value>> {
    let setting = current().await?;

    Ok(Json(json!({ "data": setting })))
}

pub async fn update(Valid(input): Valid<UpdateSettings>) -> laravel::Result<Json<Value>> {
    let mut setting = current().await?;

    update!(setting {
        site_title: input.site_title,
        redirect_status: input.redirect_status,
        analytics_retention_days: input.analytics_retention_days,
    })
    .await?;

    cache::forget("settings:redirect_status").await?;

    Ok(Json(json!({ "data": setting })))
}

async fn current() -> laravel::Result<Setting> {
    let setting: Option<Setting> = Setting::query().order_by(Setting::id.asc()).first().await?;

    match setting {
        Some(setting) => Ok(setting),
        None => {
            create!(Setting {
                site_title: "LinkShort",
                redirect_status: 302,
                analytics_retention_days: 90,
            })
            .await
        }
    }
}
