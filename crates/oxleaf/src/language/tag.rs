//! `AdminLanguage` and the chain of a language tag.

use std::borrow::Cow;
use std::fmt;
use std::sync::Arc;

use icu_locale_core::Locale;
use icu_locale_fallback::LocaleFallbacker;
use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::site::canonical_locale;

/// A language of the admin: a BCP 47 language tag in its canonical form, such as `en`, `nl-BE` or
/// `pt-BR`. A site lists the languages it offers with `Oxleaf::admin_languages`.
///
/// Any casing reads as the canonical form. A text that is not a language tag is kept as it is, and
/// the actions refuse it like any language the site does not offer.
#[derive(Clone, PartialEq, Eq, Hash)]
pub struct AdminLanguage(Arc<str>);

impl AdminLanguage {
    /// The language of a tag, in any casing.
    #[must_use]
    pub fn new(tag: &str) -> AdminLanguage {
        AdminLanguage::parse(tag).unwrap_or_else(|| AdminLanguage(tag.into()))
    }

    /// The language of a tag; `None` when the text is not a language tag.
    pub(crate) fn parse(tag: &str) -> Option<AdminLanguage> {
        canonical_locale(tag).map(|tag| AdminLanguage(tag.into()))
    }

    /// The canonical tag.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl Default for AdminLanguage {
    /// English, `en`.
    fn default() -> AdminLanguage {
        AdminLanguage("en".into())
    }
}

impl From<&str> for AdminLanguage {
    fn from(tag: &str) -> AdminLanguage {
        AdminLanguage::new(tag)
    }
}

impl fmt::Display for AdminLanguage {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl fmt::Debug for AdminLanguage {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "AdminLanguage({:?})", &*self.0)
    }
}

impl Serialize for AdminLanguage {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.0)
    }
}

impl<'de> Deserialize<'de> for AdminLanguage {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<AdminLanguage, D::Error> {
        String::deserialize(deserializer).map(|tag| AdminLanguage::new(&tag))
    }
}

impl schemars::JsonSchema for AdminLanguage {
    fn schema_name() -> Cow<'static, str> {
        "AdminLanguage".into()
    }

    fn json_schema(_: &mut schemars::SchemaGenerator) -> schemars::Schema {
        schemars::json_schema!({
            "type": "string",
            "description": "A language the admin offers, as a BCP 47 tag such as en or pt-BR."
        })
    }
}

/// A canonical tag followed by its Unicode parents whose readers share its script, nearest first:
/// `de-AT`, `de`; `pt-BR`, `pt`; and `zh-TW`, `zh-Hant`, never `zh`, which is Simplified Chinese. It
/// is the chain the framework looks up a translation by.
pub(crate) fn chain(tag: &str) -> Vec<String> {
    std::iter::successors(Some(tag.to_owned()), |tag| parent(tag)).collect()
}

/// The parent Unicode gives a tag: <https://www.unicode.org/reports/tr35/#Parent_Locales>.
fn parent(tag: &str) -> Option<String> {
    let locale = tag.parse::<Locale>().ok()?;
    // Unicode leaves out a language's usual script, but `zh-Hans-CN` belongs to `zh-Hans` too.
    if let (Some(script), Some(_)) = (locale.id.script, locale.id.region) {
        return Some(format!("{}-{script}", locale.id.language));
    }
    let mut parents = LocaleFallbacker::new()
        .for_config(Default::default())
        .fallback_for(locale.into());
    while !parents.get().is_unknown() {
        let parent = parents.get().to_string();
        if parent != tag {
            return Some(parent);
        }
        parents.step();
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_chain_ends_at_the_language_in_the_same_script() {
        for (tag, expected) in [
            ("nl", vec!["nl"]),
            ("de-AT", vec!["de-AT", "de"]),
            ("pt-BR", vec!["pt-BR", "pt"]),
            ("zh-TW", vec!["zh-TW", "zh-Hant"]),
            ("en-GB", vec!["en-GB", "en-001", "en"]),
        ] {
            assert_eq!(chain(tag), expected, "{tag}");
        }
    }

    #[test]
    fn any_casing_is_read_as_the_canonical_tag() {
        assert_eq!(AdminLanguage::new("pt-br").as_str(), "pt-BR");
        assert_eq!(AdminLanguage::parse("e"), None);
        assert_eq!(
            serde_json::from_str::<AdminLanguage>("\"NL\"").ok(),
            Some(AdminLanguage::new("nl"))
        );
    }
}
