// expect: a label takes one text
//
// AC-LANG-08: a label has one source text and no language.

use oxleaf::prelude::*;

#[derive(ContentType)]
pub struct Page {
    #[label(en = "Title", nl = "Titel")]
    pub title: String,
}

fn main() {}
