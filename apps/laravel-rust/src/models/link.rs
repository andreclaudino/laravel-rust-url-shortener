use laravel::model::{Faker, IntoCreate, create, factory, model};
use laravel::time::Timestamp;

#[model]
pub struct Link {
    pub id: i64,
    pub code: String,
    pub target_url: String,
    pub title: Option<String>,
    #[default]
    pub is_active: bool,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[factory(Link)]
pub struct LinkFactory;

impl LinkFactory {
    fn definition(fake: &mut Faker) -> impl IntoCreate<Link> {
        let code: String = fake.alphanumeric(8).to_lowercase();

        create!(Link {
            code,
            target_url: fake.url(),
            title: Some(fake.sentence()),
        })
    }
}
