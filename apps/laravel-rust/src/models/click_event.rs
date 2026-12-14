use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

#[model]
pub struct ClickEvent {
    pub id: i64,
    pub link_id: i64,
    pub referrer: Option<String>,
    pub clicked_at: Timestamp,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[factory(ClickEvent)]
pub struct ClickEventFactory;

impl ClickEventFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<ClickEvent> {
        create!(ClickEvent {
            link_id: 1,
            referrer: Some(fake.url()),
            clicked_at: laravel::now().timestamp(),
        })
    }
}
