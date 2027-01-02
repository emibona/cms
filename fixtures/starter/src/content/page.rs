use oxleaf::prelude::*;

use super::{Article, Category, PageBlock};

/// A page of the site tree, built from blocks.
#[derive(ContentType)]
#[content_type(children(Page, Article, Category))]
#[tabs(content = "Content", seo = "SEO")]
#[label("Page")]
#[label_plural("Pages")]
pub struct Page {
    #[field(required, max = 120)]
    #[label("Title")]
    pub title: String,
    #[field(max = 80)]
    #[label("Blocks")]
    pub blocks: Blocks<PageBlock>,
    #[field(tab = "seo")]
    pub seo: Seo,
}
