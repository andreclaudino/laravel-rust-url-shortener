use sqlx::PgPool;

use crate::AppState;
use crate::handlers::ClickJob;

pub async fn run(state: AppState) -> anyhow::Result<()> {
    let mut conn = state.redis.clone();

    eprintln!("linkshort-axum worker listening on redis list `clicks`");

    loop {
        let popped: Option<(String, String)> = redis::cmd("BRPOP")
            .arg("clicks")
            .arg(1)
            .query_async(&mut conn)
            .await?;

        let Some((_, payload)) = popped else {
            continue;
        };

        match serde_json::from_str::<ClickJob>(&payload) {
            Ok(job) => {
                let result = sqlx::query(
                    "INSERT INTO click_events (link_id, referrer, clicked_at) VALUES ($1, $2, $3)",
                )
                .bind(job.link_id)
                .bind(job.referrer)
                .bind(job.clicked_at)
                .execute(&state.pool)
                .await;

                if let Err(error) = result {
                    eprintln!("failed to record click: {error}");
                }
            }
            Err(error) => eprintln!("invalid click payload: {error}"),
        }
    }
}

pub async fn seed(pool: &PgPool) -> anyhow::Result<()> {
    sqlx::query("DELETE FROM click_events").execute(pool).await?;
    sqlx::query("DELETE FROM links").execute(pool).await?;

    sqlx::query(
        "INSERT INTO links (code, target_url, title, is_active, created_at, updated_at)
         SELECT 'seed' || lpad(g::text, 5, '0'),
                'https://example.com/target/' || g,
                'Seeded link ' || g,
                (g % 20 <> 0),
                now() - (g || ' minutes')::interval,
                now() - (g || ' minutes')::interval
         FROM generate_series(1, 10000) g
         ON CONFLICT (code) DO NOTHING",
    )
    .execute(pool)
    .await?;

    sqlx::query(
        "WITH seed_links AS (
             SELECT id, (row_number() OVER (ORDER BY id) - 1) AS rn, COUNT(*) OVER () AS total
             FROM links
             WHERE code LIKE 'seed%'
         )
         INSERT INTO click_events (link_id, referrer, clicked_at, created_at, updated_at)
         SELECT sl.id,
                (ARRAY['https://news.ycombinator.com/',
                       'https://www.google.com/',
                       'https://www.reddit.com/r/rust/',
                       'https://github.com/',
                       'https://t.co/'])[1 + (g % 5)],
                now() - (floor(sqrt((g % 100)::double precision) * 3) || ' days')::interval
                    - ((g % 86400) || ' seconds')::interval,
                now(),
                now()
         FROM generate_series(1, 50000) g
         JOIN seed_links sl ON sl.rn = ((g * 7919) % sl.total)",
    )
    .execute(pool)
    .await?;

    sqlx::query(
        "INSERT INTO settings (site_title, redirect_status, analytics_retention_days, created_at, updated_at)
         SELECT 'LinkShort', 302, 90, now(), now()
         WHERE NOT EXISTS (SELECT 1 FROM settings)",
    )
    .execute(pool)
    .await?;

    eprintln!("seeded 10000 links and 50000 click events");

    Ok(())
}
