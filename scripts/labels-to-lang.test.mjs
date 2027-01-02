// AC-LANG-30: the conversion of a small site. `pnpm test` runs it, without packages.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("labels-to-lang.mjs", import.meta.url));

const BEFORE = {
  "src/content/page.rs": `use oxleaf::prelude::*;

// A comment keeps #[label(en = "Old", nl = "Oud")].
#[derive(ContentType)]
#[tabs(content(en = "Content", nl = "Inhoud"), seo)]
#[label(en = "Page", nl = "Pagina")]
#[label_plural(en = "Pages", nl = "Pagina's")]
pub struct Page {
    #[label(en = "Say \\"hi\\"", nl = "Zeg \\"hoi\\"")]
    #[help(en = "Shown above the page.")]
    pub title: String,
    #[label(en = "Body", nl = "Tekst")]
    pub body: RichText,
    #[label(nl = "Auteur")]
    pub author: String,
    #[label(en = "Body", de = "Text")]
    pub summary: String,
}

#[derive(BlockSet)]
#[picker(layout(en = "Layout", nl = "Indeling"), media)]
pub enum PageBlock {
    #[picker(layout)]
    Hero(Hero),
}

#[derive(Block)]
pub struct Hero {
    #[label(en = "Body", nl = "Inhoud")]
    pub body: RichText,
}
`,
  "src/oxleaf.rs": `use oxleaf::prelude::*;

pub fn configure(ox: &mut Oxleaf) {
    ox.site_group("main", |group| {
        group.panels("Content", [Panel::list(Label::new("News").with("nl", "Nieuws")).from("/news")]);
    });
    ox.role(
        Role::new("manager")
            .label("en", "Manager")
            // The name the client uses.
            .label("nl", "Beheerder")
            .description("en", "Publishes.")
            .allow([View, Edit]),
    );
}
`,
  "src/shop.rs": `use oxleaf::admin::resource::{Column, Resource};

fn variants() -> Resource {
    Resource::new("variants", ("Variants", "Varianten"))
        .empty(("No variants yet.", "Nog geen varianten."))
        .filter(vec![("", ("All", "Alle").into())])
}

const REASONS: [(&str, (&str, &str)); 1] = [("chargeback", ("Chargeback", "Terugboeking"))];

fn reason(seen: &mut Counts, kind: Kind) -> Text {
    seen.insert(("draft", "concept"), 1);
    match kind {
        Kind::Late => ("Late", "Te laat").into(),
    }
}
`,
};

const AFTER = {
  "src/content/page.rs": `use oxleaf::prelude::*;

// A comment keeps #[label(en = "Old", nl = "Oud")].
#[derive(ContentType)]
#[tabs(content = "Content", seo)]
#[label("Page")]
#[label_plural("Pages")]
pub struct Page {
    #[label("Say \\"hi\\"")]
    #[help("Shown above the page.")]
    pub title: String,
    #[label("Body")]
    pub body: RichText,
    #[label(nl = "Auteur")]
    pub author: String,
    #[label("Body")]
    pub summary: String,
}

#[derive(BlockSet)]
#[picker(layout = "Layout", media)]
pub enum PageBlock {
    #[picker(layout)]
    Hero(Hero),
}

#[derive(Block)]
pub struct Hero {
    #[label("Body")]
    pub body: RichText,
}
`,
  "src/oxleaf.rs": `use oxleaf::prelude::*;

pub fn configure(ox: &mut Oxleaf) {
    ox.admin_languages(["en", "nl"]);

    ox.site_group("main", |group| {
        group.panels("Content", [Panel::list("News").from("/news")]);
    });
    ox.role(
        Role::new("manager")
            .label("Manager")
            // The name the client uses.
            
            .description("Publishes.")
            .allow([View, Edit]),
    );
}
`,
  "src/shop.rs": `use oxleaf::admin::resource::{Column, Resource};

fn variants() -> Resource {
    Resource::new("variants", "Variants")
        .empty("No variants yet.")
        .filter(vec![("", "All".into())])
}

const REASONS: [(&str, (&str, &str)); 1] = [("chargeback", ("Chargeback", "Terugboeking"))];

fn reason(seen: &mut Counts, kind: Kind) -> Text {
    seen.insert(("draft", "concept"), 1);
    match kind {
        Kind::Late => "Late".into(),
    }
}
`,
};

const DUTCH = {
  All: "Alle",
  Body: "Tekst",
  Content: "Inhoud",
  Late: "Te laat",
  Layout: "Indeling",
  Manager: "Beheerder",
  News: "Nieuws",
  "No variants yet.": "Nog geen varianten.",
  Page: "Pagina",
  Pages: "Pagina's",
  'Say "hi"': 'Zeg "hoi"',
  Variants: "Varianten",
};

test("a site is converted once, and what is not certain is printed and left alone", () => {
  const site = mkdtempSync(join(tmpdir(), "oxleaf-labels-"));
  const run = () => spawnSync(process.execPath, [SCRIPT, site], { encoding: "utf8" });
  const read = (path) => readFileSync(join(site, path), "utf8");
  try {
    for (const [path, source] of Object.entries(BEFORE)) {
      mkdirSync(dirname(join(site, path)), { recursive: true });
      writeFileSync(join(site, path), source);
    }

    const first = run();
    assert.equal(first.status, 1, first.stderr);
    assert.deepEqual(first.stdout.trim().split("\n"), [
      "src/content/page.rs:14: a label without an `en` text",
      'src/content/page.rs:29: "Body" has two translations in nl: kept "Tekst", left out "Inhoud"',
      'src/shop.rs:9: ("Chargeback", "Terugboeking") may be a text in two languages',
      'src/shop.rs:12: ("draft", "concept") may be a text in two languages',
      'src/oxleaf.rs:1: Oxleaf has no admin texts in de: register them with `admin_texts`, then add "de" to `admin_languages`',
    ]);
    for (const [path, source] of Object.entries(AFTER)) assert.equal(read(path), source, path);
    assert.equal(read("lang/nl.json"), `${JSON.stringify(DUTCH, null, 2)}\n`);
    assert.equal(read("lang/de.json"), '{\n  "Body": "Text"\n}\n');

    run();
    for (const [path, source] of Object.entries(AFTER)) assert.equal(read(path), source, path);
    assert.equal(read("lang/nl.json"), `${JSON.stringify(DUTCH, null, 2)}\n`);
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});
