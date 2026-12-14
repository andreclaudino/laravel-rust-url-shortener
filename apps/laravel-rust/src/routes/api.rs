use laravel::prelude::*;

use crate::http::handlers::{links, settings, stats};
use crate::http::middleware::admin_token;

pub fn routes(route: &mut Router) {
    route.get("/version", async || Json(serde_json::json!({ "laravel": laravel::VERSION })));

    route.middleware(admin_token).prefix("/admin").group(|route| {
        route.get("/links", links::index);
        route.post("/links", links::store);
        route.get("/links/{link}", links::show);
        route.put("/links/{link}", links::update);
        route.patch("/links/{link}", links::update);
        route.delete("/links/{link}", links::destroy);

        route.get("/stats/overview", stats::overview);

        route.get("/settings", settings::show);
        route.put("/settings", settings::update);
    });
}
