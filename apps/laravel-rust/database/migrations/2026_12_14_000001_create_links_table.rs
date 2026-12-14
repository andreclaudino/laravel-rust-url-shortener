use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("links", |table| {
            table.id();
            table.string("code").length(64).unique();
            table.text("target_url");
            table.string("title").nullable();
            table.boolean("is_active").default(true);
            table.timestamps();

            table.index("created_at");
        })
        .await
}
