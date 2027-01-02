use laravel::time::Timestamp;
use oxleaf::prelude::*;

use super::Category;

/// A news article, listed under the News page and on its category's page.
#[derive(ContentType)]
#[content_type(icon = "file-text")]
#[tabs(content = "Content", seo = "SEO")]
#[label("Article")]
#[label_plural("Articles")]
pub struct Article {
    #[field(required, max = 120)]
    #[label("Title")]
    pub title: String,
    #[field(multiline, max = 300)]
    #[label("Summary")]
    pub summary: String,
    #[field(required)]
    #[indexed]
    #[shared]
    #[label("Published at")]
    pub published_at: Option<Timestamp>,
    #[field(required)]
    #[indexed]
    #[shared]
    #[label("Category")]
    pub category: Option<Rel<Category>>,
    #[field(accept(image))]
    #[shared]
    #[label("Hero image")]
    pub hero_image: Option<AssetId>,
    #[label("Body")]
    pub body: RichText,
    #[field(tab = "seo")]
    pub seo: Seo,
}
