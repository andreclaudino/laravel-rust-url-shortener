use laravel::db;
use laravel::db::seeder;

#[seeder(default, without_events)]
pub async fn database() -> laravel::Result<()> {
    db::query!("DELETE FROM click_events").delete().await?;
    db::query!("DELETE FROM links").delete().await?;

    db::query!(
        "INSERT INTO links (code, target_url, title, is_active, created_at, updated_at)
         SELECT 'seed' || lpad(g::text, 5, '0'),
                'https://example.com/target/' || g,
                'Seeded link ' || g,
                (g % 20 <> 0),
                now() - (g || ' minutes')::interval,
                now() - (g || ' minutes')::interval
         FROM generate_series(1, 10000) g
         ON CONFLICT (code) DO NOTHING"
    )
    .insert()
    .await?;

    db::query!(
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
                now() - ((floor(sqrt((g % 100)::double precision) * 3)) || ' days')::interval
                    - ((g % 86400) || ' seconds')::interval,
                now(),
                now()
         FROM generate_series(1, 50000) g
         JOIN seed_links sl ON sl.rn = ((g * 7919) % sl.total)"
    )
    .insert()
    .await?;

    db::query!(
        "INSERT INTO settings (site_title, redirect_status, analytics_retention_days, created_at, updated_at)
         SELECT 'LinkShort', 302, 90, now(), now()
         WHERE NOT EXISTS (SELECT 1 FROM settings)"
    )
    .insert()
    .await?;

    Ok(())
}
