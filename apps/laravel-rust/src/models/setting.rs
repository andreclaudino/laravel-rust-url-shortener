use laravel::model::model;
use laravel::time::Timestamp;

#[model]
pub struct Setting {
    pub id: i64,
    #[default]
    pub site_title: String,
    #[default]
    pub redirect_status: i64,
    #[default]
    pub analytics_retention_days: i64,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}
