use laravel::prelude::*;

use crate::http::handlers::admin;

pub fn routes(route: &mut Router) {
    route.get("/", async || Redirect::to("/admin"));

    route.get("/admin", admin::dashboard);
    route.get("/admin/links", admin::links);
    route.get("/admin/settings", admin::settings);

    route.fallback(async || laravel::abort(404));
}
