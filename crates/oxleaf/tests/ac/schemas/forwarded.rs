//! The schema `Forwarded`: labels that reach the derives through a site's own declarative macros,
//! as `literal` and `expr` fragments, through one macro and through two. Registers `Card` in the
//! default site group `main` with the role `admin`.
//!
//! This module compiling is part of the check: before the derives read through the invisible
//! groups a forwarded fragment arrives in, every label below failed to compile.

use oxleaf::prelude::*;

macro_rules! teaser {
    ($label:literal, $plural:literal, $help:literal) => {
        #[derive(Block)]
        #[label($label)]
        #[label_plural($plural)]
        #[help($help)]
        pub struct Teaser {
            #[label($label)]
            pub heading: String,
        }
    };
}

macro_rules! card {
    ($tab:expr, $group:literal) => {
        #[derive(BlockSet)]
        #[picker(product = $group)]
        pub enum CardBlock {
            #[picker(product)]
            Teaser(Teaser),
        }

        #[derive(ContentType)]
        #[tabs(main = $tab)]
        pub struct Card {
            pub title: String,
            pub blocks: Blocks<CardBlock>,
        }
    };
}

/// Forwards its literals to `card!`: they pass through two macros, the tab as a `literal` and then
/// as an `expr`.
macro_rules! card_with {
    ($tab:literal, $group:literal) => {
        card!($tab, $group);
    };
}

teaser!(
    "Uitgelicht",
    "Teaser blocks",
    "One product in the spotlight."
);
card_with!("Inhoud", "Productblokken");

/// `Forwarded`: `Card` in the group `main`.
pub fn configure(ox: &mut Oxleaf) {
    ox.content_type::<Card>();
    super::main_group(ox);
}
