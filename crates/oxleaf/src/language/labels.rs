//! The label texts of an app, and their translations in the framework's `lang/` files.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use laravel::lang;
use serde_json::Value;

use super::{Offered, texts};
use crate::action::Extensions;
use crate::admin::Descriptions;
use crate::auth::Roles;
use crate::schema::{FieldDef, FieldKind, SchemaDescription};
use crate::site::SiteRegistry;

/// One place that shows a label text.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct LabelUse {
    /// The source text.
    pub(crate) text: String,
    /// What shows it: `article.published_at`, `demo.news`, `shop.variant_created`.
    pub(crate) place: String,
}

/// The places of every label text, in schema order: the content types, blocks and field groups, the
/// panels and their headings, the roles, and the extensions in registration order.
pub(crate) fn label_uses(
    schema: &SchemaDescription,
    sites: &SiteRegistry,
    roles: &Roles,
    extensions: &Extensions,
    descriptions: &Descriptions,
) -> Vec<LabelUse> {
    let mut uses = Uses(Vec::new());
    for def in schema.content_types() {
        uses.add(&def.label, def.handle.as_str());
        uses.add(&def.label_plural, def.handle.as_str());
        for tab in &def.tabs {
            uses.add(&tab.label, format!("{}.{}", def.handle, tab.handle));
        }
        uses.fields(&def.handle, &def.fields);
    }
    for def in schema.blocks() {
        uses.add(&def.label, def.handle.as_str());
        uses.add(&def.label_plural, def.handle.as_str());
        if let Some(help) = &def.help {
            uses.add(help, def.handle.as_str());
        }
        uses.fields(&def.handle, &def.fields);
    }
    for def in schema.groups() {
        uses.add(&def.label, def.handle.as_str());
        uses.fields(&def.handle, &def.fields);
    }
    for group in sites.groups() {
        let group = group.handle();
        for section in schema.panel_sections(group) {
            uses.add(&section.heading, group);
            for panel in &section.panels {
                uses.add(&panel.label, format!("{group}.{}", panel.handle));
            }
        }
    }
    for role in roles.iter() {
        uses.add(role.label(), role.handle());
        if let Some(description) = role.description() {
            uses.add(description, role.handle());
        }
    }
    for extension in extensions.iter() {
        uses.add(extension.label, extension.namespace);
        for (capability, label) in &extension.capabilities {
            uses.add(label, capability.key());
        }
        for (code, label) in &extension.audit_codes {
            uses.add(label, *code);
        }
        for (kind, label) in &extension.target_kinds {
            uses.add(label, kind.as_str());
        }
        for (key, label) in &extension.messages {
            uses.add(label, *key);
        }
        for (handle, value) in descriptions.source_texts(extension) {
            uses.texts(&handle, &value);
        }
    }
    uses.0
}

struct Uses(Vec<LabelUse>);

impl Uses {
    fn add(&mut self, text: &str, place: impl Into<String>) {
        self.0.push(LabelUse {
            text: text.to_owned(),
            place: place.into(),
        });
    }

    fn fields(&mut self, owner: &str, fields: &[FieldDef]) {
        for field in fields {
            let place = format!("{owner}.{}", field.handle);
            self.add(&field.label, place.as_str());
            if let Some(help) = &field.help {
                self.add(help, place.as_str());
            }
            match &field.kind {
                FieldKind::Select { options, .. } | FieldKind::MultiSelect { options, .. } => {
                    for option in options {
                        self.add(&option.label, format!("{place}.{}", option.value));
                    }
                }
                FieldKind::Blocks { groups, .. } => {
                    for group in groups {
                        self.add(&group.label, format!("{place}.{}", group.handle));
                    }
                }
                _ => {}
            }
        }
    }

    /// Every `{ "text": … }` of an admin screen's description.
    fn texts(&mut self, place: &str, value: &Value) {
        match value {
            Value::Object(object) => {
                if let Some(Value::String(text)) = object.get("text") {
                    self.add(text, place);
                }
                object.values().for_each(|value| self.texts(place, value));
            }
            Value::Array(items) => items.iter().for_each(|value| self.texts(place, value)),
            _ => {}
        }
    }
}

/// Fills the translations of every offered language, and returns the warnings: a language without a
/// file in the app's `lang/`, and a translation whose arguments differ from those of its source.
/// The locale of the caller stays as it was.
pub(super) fn resolve(offered: &[Offered], uses: &[LabelUse]) -> Vec<String> {
    let sources: BTreeSet<&str> = uses.iter().map(|used| used.text.as_str()).collect();
    let app = &laravel::config().app;
    let files = app_files(&app.base_path.join("lang"));
    let before = lang::locale();
    let mut warnings = Vec::new();

    for language in offered {
        let tag = language.tag().as_str();
        if !language.is_english() && !language.chain().iter().any(|tag| files.contains_key(tag)) {
            warnings.push(format!(
                "oxleaf: no lang/ file for the admin language \"{tag}\"; its labels show the \
                 source text"
            ));
        }
        let mut labels = HashMap::new();
        for source in &sources {
            let Some(translation) = translate(language, source, &app.fallback_locale) else {
                continue;
            };
            let message = source.contains('{') || translation.contains('{');
            if message && texts::same_arguments(source, &translation, tag) == Some(false) {
                warnings.push(format!(
                    "oxleaf: the {tag} translation of \"{source}\" takes other arguments; the \
                     source text is shown"
                ));
                continue;
            }
            labels.insert((*source).to_owned(), translation);
        }
        let _ = language.labels.set(labels);
    }

    lang::set_locale(before);
    warnings
}

/// The translation of a source text, when it differs from it. An English label without an entry is
/// its source text, whatever language the app falls back to.
fn translate(language: &Offered, source: &str, fallback: &str) -> Option<String> {
    lang::set_locale(language.tag().as_str());
    let translation = lang::get!(source);
    if translation == source {
        return None;
    }
    if language.is_english() {
        lang::set_locale(fallback);
        let other = super::chain(super::AdminLanguage::new(&fallback.replace('_', "-")).as_str());
        if !other.iter().any(|tag| tag == "en") && lang::get!(source) == translation {
            return None;
        }
    }
    Some(translation)
}

/// A label text a language has no translation for.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct MissingLabel {
    /// The source text.
    pub(crate) text: String,
    /// The first place that shows it.
    pub(crate) place: String,
    /// The number of places that show it.
    pub(crate) count: usize,
}

/// The label texts without a translation in a language, sorted by text. A text is translated when
/// the app's own files hold it, also when it reads the same in both languages, or when a package's
/// translation differs from what the fallback locale gives; from the source text when the app falls
/// back to this language itself.
pub(crate) fn missing_labels(language: &Offered, uses: &[LabelUse]) -> Vec<MissingLabel> {
    let mut places: BTreeMap<&str, (&str, usize)> = BTreeMap::new();
    for used in uses {
        places.entry(&used.text).or_insert((&used.place, 0)).1 += 1;
    }
    let app = &laravel::config().app;
    let own = app_texts(&app.base_path.join("lang"), language.chain());
    let falls_back =
        super::chain(super::AdminLanguage::new(&app.fallback_locale.replace('_', "-")).as_str())
            .iter()
            .any(|tag| language.chain().contains(tag));
    let before = lang::locale();
    let missing = places
        .into_iter()
        .filter(|(text, _)| {
            !own.contains(*text) && {
                lang::set_locale(language.tag().as_str());
                let translation = lang::get!(text);
                if falls_back {
                    return translation == **text;
                }
                lang::set_locale(app.fallback_locale.as_str());
                translation == lang::get!(text)
            }
        })
        .map(|(text, (place, count))| MissingLabel {
            text: text.to_owned(),
            place: place.to_owned(),
            count,
        })
        .collect();
    lang::set_locale(before);
    missing
}

/// The source texts that the app's files of these tags translate.
fn app_texts(directory: &std::path::Path, tags: &[String]) -> BTreeSet<String> {
    app_files(directory)
        .into_iter()
        .filter(|(tag, _)| tags.contains(tag))
        .filter_map(|(_, path)| {
            let json = std::fs::read(path).ok()?;
            serde_json::from_slice::<BTreeMap<String, Value>>(&json).ok()
        })
        .flatten()
        .filter(|(_, translation)| translation.as_str().is_some_and(|text| !text.is_empty()))
        .map(|(text, _)| text)
        .collect()
}

/// The translation files in the app's `lang` directory by their canonical tag.
fn app_files(directory: &std::path::Path) -> BTreeMap<String, std::path::PathBuf> {
    std::fs::read_dir(directory)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name();
            let locale = name.to_str()?.strip_suffix(".json")?.replace('_', "-");
            Some((crate::site::canonical_locale(&locale)?, entry.path()))
        })
        .collect()
}

#[cfg(all(test, feature = "testing"))]
mod tests {
    use super::*;
    use crate::language::Languages;
    use crate::testing::{TestApp, ux};

    /// The warnings of a boot with the UX registration and a Dutch file, for one label text.
    async fn warnings(dutch: Option<&str>) -> Vec<String> {
        let mut builder = TestApp::builder().configure(ux::configure);
        if let Some(json) = dutch {
            builder = builder.lang("nl", json);
        }
        let app = builder.build().await;
        let uses = [LabelUse {
            text: "Delete {sku}?".to_owned(),
            place: "shop.variants".to_owned(),
        }];
        app.scope(async || {
            let languages = laravel::resolve::<Languages>().await.expect("registered");
            lang::set_locale("fr");
            let warnings = resolve(&languages.offered, &uses);
            assert_eq!(lang::locale(), "fr", "the caller's locale stays");
            warnings
        })
        .await
    }

    /// AC-LANG-17 and AC-LANG-18.
    #[laravel::test]
    async fn a_missing_file_and_a_translation_with_other_arguments_are_warned_of() {
        let missing = warnings(None).await;
        assert_eq!(missing.len(), 1, "{missing:?}");
        assert!(missing[0].contains("no lang/ file for the admin language \"nl\""));

        let other = warnings(Some(r#"{ "Delete {sku}?": "{code} verwijderen?" }"#)).await;
        assert_eq!(other.len(), 1, "{other:?}");
        assert!(other[0].contains("Delete {sku}?") && other[0].contains("nl"));

        let fits = r#"{ "Delete {sku}?": "{sku} verwijderen?" }"#;
        assert_eq!(warnings(Some(fits)).await, Vec::<String>::new());
    }
}
