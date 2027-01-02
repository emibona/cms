use oxleaf::prelude::*;

/// A news category; its page lists the articles that name it.
#[derive(ContentType)]
#[content_type(icon = "tags")]
#[label("Category")]
#[label_plural("Categories")]
pub struct Category {
    #[field(required, max = 60)]
    pub title: String,
    #[field(multiline, max = 300)]
    pub description: String,
}
