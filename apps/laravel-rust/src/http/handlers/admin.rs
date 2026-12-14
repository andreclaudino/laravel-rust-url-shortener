use laravel::inertia::{self, Page, props};

pub async fn dashboard() -> Page {
    inertia::render("Admin/Dashboard", props! {})
}

pub async fn links() -> Page {
    inertia::render("Admin/Links", props! {})
}

pub async fn settings() -> Page {
    inertia::render("Admin/Settings", props! {})
}
