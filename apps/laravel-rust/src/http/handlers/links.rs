use laravel::cache;
use laravel::http::{Created, NoContent};
use laravel::model::{create, update};
use laravel::prelude::*;
use rand::distr::{Alphanumeric, SampleString};
use serde_json::{Value, json};

use crate::models::Link;

#[laravel::input]
#[validate(anyone)]
pub struct StoreLink {
    #[validate(required, max_length(2048), url)]
    pub target_url: String,
    #[validate(alpha_dash, min_length(3), max_length(64), unique(Link::code))]
    pub code: Option<String>,
    #[validate(max_length(255))]
    pub title: Option<String>,
}

#[laravel::input]
#[validate(anyone)]
pub struct UpdateLink {
    #[validate(max_length(2048), url)]
    pub target_url: Option<String>,
    #[validate(max_length(255))]
    pub title: Option<String>,
    pub is_active: Option<bool>,
}

#[laravel::query]
pub struct LinkFilters {
    #[default = 1]
    #[validate(min_value(1))]
    pub page: u32,
    #[default = 20]
    #[validate(min_value(1), max_value(100))]
    pub per_page: u32,
    #[validate(max_length(100))]
    pub search: Option<String>,
}

pub async fn index(Query(filters): Query<LinkFilters>) -> laravel::Result<Json<Value>> {
    let mut query = Link::query();

    if let Some(search) = filters.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let term = search.to_string();
        query = query.filter(
            Link::code.contains(term.clone())
                | Link::target_url.contains(term.clone())
                | Link::title.contains(term),
        );
    }

    let links = query.order_by(Link::id.desc()).paginate(filters.per_page as u64).await?;

    let meta = json!({
        "current_page": links.current_page(),
        "per_page": links.per_page(),
        "last_page": links.last_page(),
        "total": links.total(),
    });

    Ok(Json(json!({ "data": links.items(), "meta": meta })))
}

pub async fn show(link: Link) -> Json<Value> {
    Json(json!({ "data": link }))
}

pub async fn store(Valid(input): Valid<StoreLink>) -> laravel::Result<Created<Value>> {
    let code = match input.code {
        Some(code) => code.to_lowercase(),
        None => generate_unique_code().await?,
    };

    let link = create!(Link {
        code,
        target_url: input.target_url,
        title: input.title,
    })
    .await?;

    Ok(Created(json!({ "data": link })))
}

pub async fn update(link: Link, Valid(input): Valid<UpdateLink>) -> laravel::Result<Json<Value>> {
    let mut link = link;
    let previous_code = link.code.clone();

    let target_url = input.target_url.unwrap_or_else(|| link.target_url.clone());
    let title = input.title.or_else(|| link.title.clone());
    let is_active = input.is_active.unwrap_or(link.is_active);

    update!(link {
        target_url: target_url,
        title: title,
        is_active: is_active,
    })
    .await?;

    cache::forget(&format!("link:{previous_code}")).await?;

    Ok(Json(json!({ "data": link })))
}

pub async fn destroy(link: Link) -> laravel::Result<NoContent> {
    let code = link.code.clone();
    link.delete().await?;
    cache::forget(&format!("link:{code}")).await?;

    Ok(NoContent)
}

async fn generate_unique_code() -> laravel::Result<String> {
    for _ in 0..10 {
        let code = Alphanumeric.sample_string(&mut rand::rng(), 7).to_lowercase();
        let exists = Link::query().filter(Link::code.eq(code.clone())).exists().await?;

        if !exists {
            return Ok(code);
        }
    }

    laravel::abort!(500, "Could not generate a unique code");
}
