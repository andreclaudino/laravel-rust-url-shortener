use laravel::model::create;
use laravel::queue::{Queueable, job};
use laravel::time::Timestamp;

use crate::models::ClickEvent;

#[derive(Queueable)]
pub struct RecordClick {
    pub link_id: i64,
    pub referrer: Option<String>,
    pub clicked_at: Timestamp,
}

#[job]
impl RecordClick {
    pub async fn handle(self) -> laravel::Result<()> {
        create!(ClickEvent {
            link_id: self.link_id,
            referrer: self.referrer,
            clicked_at: self.clicked_at,
        })
        .await?;

        Ok(())
    }
}
