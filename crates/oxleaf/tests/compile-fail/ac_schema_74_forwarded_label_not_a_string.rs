// expect: a label takes one text, as in #[label("Title")]; translations go in lang/<locale>.json
//
// AC-SCHEMA-74: a label value forwarded by a declarative macro must still be a string literal.

use oxleaf::prelude::*;

#[derive(Block)]
pub struct Teaser {
    pub heading: String,
}

macro_rules! product_blocks {
    ($group:literal) => {
        #[derive(BlockSet)]
        #[picker(product = $group)]
        pub enum ProductBlock {
            #[picker(product)]
            Teaser(Teaser),
        }
    };
}

product_blocks!(42);

fn main() {}
