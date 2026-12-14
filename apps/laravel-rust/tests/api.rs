use app::jobs::RecordClick;
use laravel::queue;
use laravel::testing::prelude::*;

const TOKEN: &str = "dev-admin-token";

#[laravel::test]
async fn admin_endpoints_require_the_admin_token(app: Application) {
    app.get("/api/admin/links").await.assert_unauthorized();
    app.get("/api/admin/links")
        .header("x-admin-token", "wrong-token")
        .await
        .assert_unauthorized();
}

#[laravel::test]
async fn admins_can_create_list_update_and_delete_links(app: Application) -> laravel::Result<()> {
    app.post("/api/admin/links")
        .header("x-admin-token", TOKEN)
        .json(json!({
            "target_url": "https://example.com/launch",
            "code": "launch",
            "title": "Launch page",
        }))
        .await
        .assert_created()
        .assert_json_path("data.code", "launch");

    app.assert_database_has("links", json!({ "code": "launch", "is_active": true })).await;

    app.get("/api/admin/links?search=launch")
        .header("x-admin-token", TOKEN)
        .await
        .assert_ok()
        .assert_json_path("meta.total", 1)
        .assert_json_path("data.0.code", "launch");

    let id = app
        .get("/api/admin/links")
        .header("x-admin-token", TOKEN)
        .await
        .json()["data"][0]["id"]
        .as_i64()
        .expect("link id");

    app.put(format!("/api/admin/links/{id}"))
        .header("x-admin-token", TOKEN)
        .json(json!({ "title": "Updated", "is_active": false }))
        .await
        .assert_ok()
        .assert_json_path("data.title", "Updated")
        .assert_json_path("data.is_active", false);

    app.delete(format!("/api/admin/links/{id}"))
        .header("x-admin-token", TOKEN)
        .await
        .assert_no_content();

    app.assert_database_missing("links", json!({ "id": id })).await;

    Ok(())
}

#[laravel::test]
async fn invalid_link_input_returns_validation_errors(app: Application) {
    app.post("/api/admin/links")
        .header("x-admin-token", TOKEN)
        .json(json!({ "target_url": "not-a-url", "code": "Bad Code!" }))
        .await
        .assert_status(422)
        .assert_json_path("errors.target_url.0", "The target url field must be a valid URL.");
}

#[laravel::test]
async fn redirects_known_links_and_queues_the_click(app: Application) -> laravel::Result<()> {
    let queue = queue::fake();

    app.post("/api/admin/links")
        .header("x-admin-token", TOKEN)
        .json(json!({ "target_url": "https://example.com/target", "code": "gothere" }))
        .await
        .assert_created();

    app.get("/gothere")
        .header("referer", "https://news.ycombinator.com/")
        .await
        .assert_status(302)
        .assert_header("location", "https://example.com/target");

    queue.assert_pushed_where::<RecordClick>(|job| job.referrer.as_deref() == Some("https://news.ycombinator.com/"));

    app.get("/missing-code").await.assert_not_found();

    Ok(())
}

#[laravel::test]
async fn admins_can_update_settings(app: Application) -> laravel::Result<()> {
    app.put("/api/admin/settings")
        .header("x-admin-token", TOKEN)
        .json(json!({
            "site_title": "Links",
            "redirect_status": 301,
            "analytics_retention_days": 30,
        }))
        .await
        .assert_ok()
        .assert_json_path("data.redirect_status", 301);

    app.get("/api/admin/settings")
        .header("x-admin-token", TOKEN)
        .await
        .assert_ok()
        .assert_json_path("data.site_title", "Links");

    app.put("/api/admin/settings")
        .header("x-admin-token", TOKEN)
        .json(json!({ "site_title": "", "redirect_status": 200, "analytics_retention_days": 0 }))
        .await
        .assert_status(422);

    Ok(())
}
