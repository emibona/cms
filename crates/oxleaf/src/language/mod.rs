//! The languages of the admin: the ones a site offers, the admin's own texts in each, and the
//! translations of the label texts a site or an extension gives in Rust.
//!
//! The admin's own texts are ICU messages under semantic keys, one flat JSON object per language,
//! composed when the app registers its services. Label texts are their own key: the framework's
//! localization translates them from `lang/<locale>.json`, and the provider's `boot` resolves every
//! one of them once per offered language.

mod labels;
mod tag;
mod texts;

use std::collections::{BTreeMap, HashMap};
use std::sync::OnceLock;

use serde_json::{Map, Value};

pub(crate) use self::labels::{LabelUse, label_uses, missing_labels};
pub use self::tag::AdminLanguage;
pub(crate) use self::tag::chain;
use self::texts::{Shipped, Texts};
use crate::action::Error;
use crate::schema::{FieldPath, Problem, Tier};

/// The message key of a language the site does not offer.
pub(crate) const UNKNOWN: &str = "account.languageUnknown";

/// What a site registers about the languages of its admin.
#[derive(Clone, Debug, Default)]
pub(crate) struct Registration {
    /// The tags of `admin_languages`; `None` without a call.
    pub(crate) offered: Option<Vec<&'static str>>,
    /// The tag and the JSON of every `admin_texts` call, in order.
    pub(crate) texts: Vec<(&'static str, &'static str)>,
}

/// The languages the admin offers, in the site's order. At least one.
#[derive(Debug)]
pub(crate) struct Languages {
    pub(super) offered: Vec<Offered>,
    /// One warning per `admin_texts` call with entries that were left out.
    warnings: Vec<String>,
}

/// One offered language.
#[derive(Debug)]
pub(crate) struct Offered {
    tag: AdminLanguage,
    /// The tag and its parents, nearest first.
    chain: Vec<String>,
    texts: Texts,
    /// The translations that differ from their source text; filled once by the provider's `boot`.
    labels: OnceLock<HashMap<String, String>>,
}

impl Default for Languages {
    /// English only, which a site without `admin_languages` offers.
    fn default() -> Self {
        Self::build(&Registration::default()).unwrap_or_else(|_| Self {
            offered: vec![Offered::new(AdminLanguage::default(), Texts::default())],
            warnings: Vec::new(),
        })
    }
}

impl Languages {
    /// The languages of a registration, or the first problem as the boot error's text after
    /// `oxleaf: `.
    ///
    /// # Errors
    ///
    /// An empty list, a tag that is not a language tag or is listed twice, a language without admin
    /// texts, and registered texts that are not a JSON object of texts.
    pub(crate) fn build(registration: &Registration) -> Result<Languages, String> {
        let tags = registration.offered.clone().unwrap_or_else(|| vec!["en"]);
        if tags.is_empty() {
            return Err("admin_languages needs at least one language".to_owned());
        }
        let mut offered: Vec<AdminLanguage> = Vec::with_capacity(tags.len());
        for tag in tags {
            let language = AdminLanguage::parse(tag)
                .ok_or_else(|| format!("the admin language \"{tag}\" is not a language tag"))?;
            if offered.contains(&language) {
                return Err(format!("the admin language \"{language}\" is listed twice"));
            }
            offered.push(language);
        }
        let shipped = Shipped::embedded();
        let (registered, warnings) = texts::registered(&registration.texts, &shipped)?;
        let offered = offered
            .into_iter()
            .map(|tag| {
                let texts = Texts::compose(&tag, &registered, &shipped).ok_or_else(|| {
                    format!(
                        "the admin language \"{tag}\" has no admin texts; register them with \
                         ox.admin_texts(\"{tag}\", …)"
                    )
                })?;
                Ok(Offered::new(tag, texts))
            })
            .collect::<Result<Vec<Offered>, String>>()?;
        Ok(Languages { offered, warnings })
    }

    /// The offered languages, in the site's order.
    pub(crate) fn iter(&self) -> impl Iterator<Item = &Offered> {
        self.offered.iter()
    }

    /// The language a person gets when nothing else decides.
    pub(crate) fn first(&self) -> &Offered {
        &self.offered[0]
    }

    /// The offered language with this tag, in any casing.
    pub(crate) fn find(&self, tag: &AdminLanguage) -> Option<&Offered> {
        self.offered.iter().find(|offered| offered.tag == *tag)
    }

    /// The language of a user: the stored one, else the first offered one of its chain, else the
    /// first offered language.
    pub(crate) fn of(&self, stored: &AdminLanguage) -> &Offered {
        chain(stored.as_str())
            .iter()
            .find_map(|tag| self.by_tag(tag))
            .unwrap_or_else(|| self.first())
    }

    fn by_tag(&self, tag: &str) -> Option<&Offered> {
        self.offered
            .iter()
            .find(|offered| offered.tag.as_str() == tag)
    }

    /// The language an `Accept-Language` header asks for. Ranges go by descending quality, the
    /// earlier one on a tie. A range takes the first offered language of its own chain, else the
    /// first offered language within the range.
    pub(crate) fn negotiate(&self, header: Option<&str>) -> &Offered {
        let mut ranges: Vec<(&str, f32)> = header
            .unwrap_or_default()
            .split(',')
            .filter_map(range)
            .collect();
        ranges.sort_by(|(_, a), (_, b)| b.total_cmp(a));
        ranges
            .into_iter()
            .find_map(|(range, _)| {
                let range = crate::site::canonical_locale(range)?;
                chain(&range)
                    .iter()
                    .find_map(|tag| self.by_tag(tag))
                    .or_else(|| {
                        self.offered
                            .iter()
                            .find(|offered| offered.chain.contains(&range))
                    })
            })
            .unwrap_or_else(|| self.first())
    }

    /// The problem of an input that names a language the site does not offer.
    pub(crate) fn problem(&self, language: &AdminLanguage, path: &str) -> Option<Problem> {
        self.find(language)
            .is_none()
            .then(|| Problem::new(FieldPath::from(path), UNKNOWN, Tier::Save))
    }

    /// What the admin version hashes: every language's texts and translated labels.
    pub(crate) fn versions(&self) -> String {
        self.offered
            .iter()
            .map(|offered| {
                let labels: BTreeMap<_, _> = offered.labels.get().into_iter().flatten().collect();
                format!("{}={}{labels:?};", offered.tag, offered.digest())
            })
            .collect()
    }

    /// Resolves every label text once per offered language, in the app's context: the framework
    /// reads the translation files at start only. Returns the warnings of the boot, those of
    /// `admin_texts` first.
    pub(crate) fn resolve_labels(&self, uses: &[LabelUse]) -> Vec<String> {
        let mut warnings = self.warnings.clone();
        warnings.extend(labels::resolve(&self.offered, uses));
        warnings
    }
}

/// A range of an `Accept-Language` header with its quality; `None` for a quality of 0.
fn range(part: &str) -> Option<(&str, f32)> {
    let mut pieces = part.split(';');
    let tag = pieces.next()?.trim();
    let quality = pieces
        .find_map(|piece| {
            let (name, value) = piece.split_once('=')?;
            name.trim()
                .eq_ignore_ascii_case("q")
                .then(|| value.trim().parse::<f32>().unwrap_or(0.0))
        })
        .unwrap_or(1.0);
    (quality > 0.0).then_some((tag, quality))
}

impl Offered {
    fn new(tag: AdminLanguage, texts: Texts) -> Offered {
        Offered {
            chain: chain(tag.as_str()),
            tag,
            texts,
            labels: OnceLock::new(),
        }
    }

    /// The language's tag.
    pub(crate) fn tag(&self) -> &AdminLanguage {
        &self.tag
    }

    /// Whether the language is English: its labels are their source texts.
    pub(crate) fn is_english(&self) -> bool {
        self.chain.iter().any(|tag| tag == "en")
    }

    /// The tag and its parents, nearest first.
    pub(crate) fn chain(&self) -> &[String] {
        &self.chain
    }

    /// A label text in this language; the source text without a translation.
    pub(crate) fn label<'a>(&'a self, source: &'a str) -> &'a str {
        self.labels
            .get()
            .and_then(|labels| labels.get(source))
            .map_or(source, String::as_str)
    }

    /// An admin text, formatted on the server.
    ///
    /// # Errors
    ///
    /// An unknown key, which every key is without a built admin bundle, or an absent argument.
    pub(crate) fn text(&self, key: &str, args: &Map<String, Value>) -> Result<String, String> {
        self.texts.format(key, args)
    }

    /// The composed texts as the JSON object the admin loads.
    pub(crate) fn texts_json(&self) -> &str {
        self.texts.json()
    }

    /// [`texts_json`](Self::texts_json), compressed.
    pub(crate) fn texts_gzip(&self) -> &[u8] {
        self.texts.gzip()
    }

    /// The digest of [`texts_json`](Self::texts_json), part of its URL.
    pub(crate) fn digest(&self) -> &str {
        self.texts.digest()
    }

    /// The URL of the composed texts.
    pub(crate) fn texts_url(&self) -> String {
        format!("{}{}-{}.json", texts::BASE, self.tag, self.digest())
    }

    /// The keys whose text is the English one, for want of a text in the language.
    pub(crate) fn untranslated(&self) -> &[String] {
        self.texts.untranslated()
    }
}

/// The `validation_failed` of a read input that names a language the site does not offer.
pub(crate) fn refused(problem: Problem) -> Error {
    Error::validation_failed(vec![problem])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offering(tags: &[&'static str]) -> Result<Languages, String> {
        Languages::build(&Registration {
            offered: Some(tags.to_vec()),
            texts: vec![("de", "{}"), ("pl", "{}"), ("zh", "{}")],
        })
    }

    #[test]
    fn a_user_gets_the_nearest_offered_language() {
        let languages = offering(&["en", "de"]).expect("valid");
        for (stored, language) in [("de", "de"), ("de-AT", "de"), ("nl", "en"), ("en-US", "en")] {
            assert_eq!(
                languages.of(&AdminLanguage::new(stored)).tag().as_str(),
                language,
                "{stored}"
            );
        }
    }

    #[test]
    fn a_header_picks_by_quality_and_then_by_order() {
        let languages = offering(&["en", "de-AT", "pl"]).expect("valid");
        for (header, language) in [
            (Some("pl;q=0.4, de;q=0.9"), "de-AT"),
            (Some("de-CH"), "en"),
            (Some("PL-pl, de-AT"), "pl"),
            (Some("pl;q=0, *"), "en"),
            (None, "en"),
        ] {
            assert_eq!(
                languages.negotiate(header).tag().as_str(),
                language,
                "{header:?}"
            );
        }
    }
}
