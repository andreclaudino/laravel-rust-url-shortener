use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("click_events", |table| {
            table.id();
            table.foreign_id("link_id").constrained().cascade_on_delete();
            table.string("referrer").nullable();
            table.timestamp("clicked_at").use_current();
            table.timestamps();

            table.index(["link_id", "clicked_at"]);
            table.index("clicked_at");
        })
        .await
}
