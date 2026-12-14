use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("settings", |table| {
            table.id();
            table.string("site_title").default("LinkShort");
            table.integer("redirect_status").default(302);
            table.integer("analytics_retention_days").default(90);
            table.timestamps();
        })
        .await
}
