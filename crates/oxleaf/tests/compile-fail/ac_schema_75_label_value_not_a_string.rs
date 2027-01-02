// expect: a label takes one text, as in #[label("Title")]; translations go in lang/<locale>.json
//
// AC-SCHEMA-75: a label value is a string literal, not a constant that holds one.

use oxleaf::prelude::*;

const TITLE: &str = "Title";

#[derive(ContentType)]
pub struct Page {
    #[label(TITLE)]
    pub title: String,
}

fn main() {}
