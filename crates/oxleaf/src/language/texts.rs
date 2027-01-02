//! The admin's own texts: the ones Oxleaf ships, the ones a site or a language crate registers, and
//! the complete set each offered language is composed to.

use std::collections::{BTreeMap, BTreeSet};
use std::io::Write as _;

use icu_plurals::PluralRules;
use serde_json::{Map, Value};

use super::{AdminLanguage, chain};
use crate::admin::{AdminBundle, short_hash};
use crate::site::strings::message::{self, Message};

/// The URL prefix of the composed texts.
pub(crate) const BASE: &str = "/admin/texts/";

/// The texts of one tag, by key.
type Entries = BTreeMap<String, String>;

/// The texts in Oxleaf's own admin bundle, one file per language.
pub(super) struct Shipped {
    bundle: AdminBundle,
    /// The English texts, which define the keys and their arguments; `None` while the bundle is not
    /// built, which only happens in a checkout of Oxleaf.
    english: Option<Entries>,
}

impl Shipped {
    /// The texts embedded in the crate.
    pub(super) fn embedded() -> Shipped {
        let bundle = AdminBundle::embedded();
        let english = file(&bundle, "en");
        Shipped { bundle, english }
    }
}

fn file(bundle: &AdminBundle, tag: &str) -> Option<Entries> {
    serde_json::from_slice(&bundle.file(&format!("texts/{tag}.json"))?).ok()
}

/// The argument names of a message, or why it does not parse. The kind of an argument may differ
/// between languages: one may need a plural where another does not.
fn arguments(text: &str, tag: &str, rules: &PluralRules) -> Result<BTreeSet<String>, String> {
    let (_, arguments) = Message::compile(text, tag, rules)?;
    Ok(arguments.into_iter().map(|(name, _)| name).collect())
}

/// Whether two messages take the same arguments; `None` when the source does not parse.
pub(super) fn same_arguments(source: &str, translation: &str, tag: &str) -> Option<bool> {
    let english = arguments(source, "en", &message::rules("en").ok()?).ok()?;
    let rules = message::rules(tag).ok()?;
    Some(arguments(translation, tag, &rules).is_ok_and(|given| given == english))
}

/// The registered texts by tag, a later call over an earlier one, and one warning per call that had
/// entries which do not fit this version: an unknown key, a message that does not parse or one whose
/// arguments differ from the English ones. Those are left out.
///
/// # Errors
///
/// A tag that is not a language tag, and JSON that is not a flat object of texts.
pub(super) fn registered(
    calls: &[(&'static str, &'static str)],
    shipped: &Shipped,
) -> Result<(BTreeMap<String, Entries>, Vec<String>), String> {
    let mut registered: BTreeMap<String, Entries> = BTreeMap::new();
    let mut warnings = Vec::new();
    for (written, json) in calls {
        let tag = AdminLanguage::parse(written)
            .ok_or_else(|| format!("the admin language \"{written}\" is not a language tag"))?;
        let tag = tag.as_str();
        let given: Entries = serde_json::from_str(json)
            .map_err(|_| format!("the admin texts for \"{tag}\" are not a JSON object of texts"))?;
        let entries = registered.entry(tag.to_owned()).or_default();
        let mut left_out = Vec::new();
        for (key, text) in given {
            let fits = shipped.english.as_ref().is_none_or(|english| {
                english
                    .get(&key)
                    .is_some_and(|source| same_arguments(source, &text, tag) == Some(true))
            });
            if !fits {
                left_out.push(key);
            } else if !text.is_empty() {
                entries.insert(key, text);
            }
        }
        if !left_out.is_empty() {
            let shown: Vec<&str> = left_out.iter().take(5).map(String::as_str).collect();
            warnings.push(format!(
                "oxleaf: {} of the admin texts for \"{tag}\" do not fit this version and show \
                 another language: {}{}",
                left_out.len(),
                shown.join(", "),
                if left_out.len() > shown.len() {
                    ", …"
                } else {
                    ""
                }
            ));
        }
    }
    Ok((registered, warnings))
}

/// The gzip form of `bytes`; empty when it cannot be made, which writing to memory never causes.
fn gzip(bytes: &[u8]) -> Vec<u8> {
    let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
    encoder
        .write_all(bytes)
        .and_then(|()| encoder.finish())
        .unwrap_or_default()
}

/// The complete texts of one offered language.
#[derive(Debug, Default)]
pub(super) struct Texts {
    tag: String,
    entries: Entries,
    /// The tag each key's text came from, when it is not the language itself: what its plural rules
    /// follow.
    origins: BTreeMap<String, String>,
    untranslated: Vec<String>,
    json: String,
    gzip: Vec<u8>,
    digest: String,
}

impl Texts {
    /// For every key of the English file the first text of the tag's chain, a registered one before
    /// the shipped one; else the English text. `None` when no tag of the chain has texts.
    pub(super) fn compose(
        language: &AdminLanguage,
        registered: &BTreeMap<String, Entries>,
        shipped: &Shipped,
    ) -> Option<Texts> {
        let Some(english) = &shipped.english else {
            return Some(Texts::default());
        };
        let sources: Vec<(String, Option<&Entries>, Option<Entries>)> = chain(language.as_str())
            .into_iter()
            .map(|tag| {
                let (own, file) = (registered.get(&tag), file(&shipped.bundle, &tag));
                (tag, own, file)
            })
            .collect();
        if sources
            .iter()
            .all(|(_, own, file)| own.is_none() && file.is_none())
        {
            return None;
        }
        let mut entries = Entries::new();
        let mut origins = BTreeMap::new();
        let mut untranslated = Vec::new();
        for (key, source) in english {
            let found = sources.iter().find_map(|(tag, own, file)| {
                let text = own
                    .and_then(|own| own.get(key))
                    .or_else(|| file.as_ref()?.get(key))?;
                Some((tag.as_str(), text))
            });
            let (tag, text) = found.unwrap_or_else(|| {
                untranslated.push(key.clone());
                ("en", source)
            });
            entries.insert(key.clone(), text.clone());
            if tag != language.as_str() {
                origins.insert(key.clone(), tag.to_owned());
            }
        }
        let json = serde_json::to_string(&entries).unwrap_or_default();
        Some(Texts {
            tag: language.as_str().to_owned(),
            digest: short_hash(json.as_bytes()),
            gzip: gzip(json.as_bytes()),
            json,
            entries,
            origins,
            untranslated,
        })
    }

    pub(super) fn format(&self, key: &str, args: &Map<String, Value>) -> Result<String, String> {
        let text = self
            .entries
            .get(key)
            .ok_or_else(|| format!("unknown admin text `{key}`"))?;
        let tag = self.origins.get(key).unwrap_or(&self.tag);
        let (message, _) = Message::compile(text, tag, &message::rules(tag)?)?;
        message.format(args)
    }

    pub(super) fn json(&self) -> &str {
        &self.json
    }

    pub(super) fn gzip(&self) -> &[u8] {
        &self.gzip
    }

    pub(super) fn digest(&self) -> &str {
        &self.digest
    }

    pub(super) fn untranslated(&self) -> &[String] {
        &self.untranslated
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_shipped_text_reads_on_the_server_with_the_arguments_of_english() {
        let shipped = Shipped::embedded();
        let english = shipped.english.as_ref().expect("the admin bundle is built");
        let dutch = file(&shipped.bundle, "nl").expect("Dutch ships");
        for (key, source) in english {
            assert_eq!(
                same_arguments(source, &dutch[key], "nl"),
                Some(true),
                "{key}"
            );
        }
    }

    #[test]
    fn entries_that_do_not_fit_are_counted_and_left_out() {
        let shipped = Shipped::embedded();
        let json = r#"{ "gone.key": "x", "list.empty": "Brak {name}", "leaf.save": "Zapisz" }"#;

        let (registered, warnings) = registered(&[("pl", json)], &shipped).expect("valid");

        assert_eq!(registered["pl"].len(), 1);
        assert_eq!(registered["pl"]["leaf.save"], "Zapisz");
        assert_eq!(warnings.len(), 1, "{warnings:?}");
        for part in ["2 of the admin texts", "gone.key", "list.empty"] {
            assert!(warnings[0].contains(part), "{warnings:?}");
        }
    }
}
