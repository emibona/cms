// expect: a label takes one text
//
// AC-LANG-09: a picker group is a handle, or a handle and one source text.

use oxleaf::prelude::*;

#[derive(Block)]
pub struct Hero {
    pub heading: String,
}

#[derive(BlockSet)]
#[picker(layout(en = "Layout"))]
pub enum PageBlock {
    #[picker(layout)]
    Hero(Hero),
}

fn main() {}
