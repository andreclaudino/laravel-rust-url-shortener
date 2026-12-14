use laravel::http::{Next, Request, Response, middleware};
use laravel::prelude::*;

use crate::config::services::Admin;

#[middleware]
pub async fn admin_token(request: Request, next: Next) -> Response {
    let expected = laravel::config().section::<Admin>().token.clone();
    let provided = request
        .header("x-admin-token")
        .or_else(|| request.header("authorization").and_then(|value| value.strip_prefix("Bearer ")));

    match provided {
        Some(token) if token == expected => next.run(request).await,
        _ => Json(serde_json::json!({ "message": "Unauthenticated." }))
            .with_status(StatusCode::UNAUTHORIZED)
            .into_response(),
    }
}
