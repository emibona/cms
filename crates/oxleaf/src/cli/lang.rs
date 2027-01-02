//! `oxleaf:lang:check`: what the offered admin languages lack. It reads the running registration and
//! the app's `lang/` files; it needs no database and changes nothing.

use laravel::console::{Command, Console, clap};
use serde_json::{Value, json};

use super::output::Output;
use crate::action::Extensions;
use crate::admin::Descriptions;
use crate::auth::{AdminLanguage, Roles};
use crate::language::{Languages, label_uses, missing_labels};
use crate::schema::SchemaDescription;
use crate::site::SiteRegistry;

/// List the labels and admin texts that the admin languages lack.
#[derive(clap::Parser, Debug)]
#[command(name = "oxleaf:lang:check")]
pub(crate) struct LangCheck {
    /// Check only this language. Repeatable.
    #[arg(long)]
    language: Vec<String>,
    /// Print the result as one JSON object.
    #[arg(long)]
    json: bool,
}

impl Command for LangCheck {
    async fn handle(self, console: &mut Console) -> laravel::Result<u8> {
        let languages = laravel::resolve::<Languages>().await?;
        for tag in &self.language {
            if languages.find(&AdminLanguage::new(tag)).is_none() {
                console.error(format!("The admin does not offer the language {tag}."));
                return Ok(2);
            }
        }
        let wanted: Vec<AdminLanguage> = self
            .language
            .iter()
            .map(|tag| AdminLanguage::new(tag))
            .collect();
        let schema = laravel::resolve::<SchemaDescription>().await?;
        let sites = laravel::resolve::<SiteRegistry>().await?;
        let roles = laravel::resolve::<Roles>().await?;
        let extensions = laravel::resolve::<Extensions>().await?;
        let descriptions = laravel::resolve::<Descriptions>().await?;
        let uses = label_uses(&schema, &sites, &roles, &extensions, &descriptions);

        let mut complete = true;
        let mut checked: Vec<Value> = Vec::new();
        for language in languages.iter().filter(|language| {
            !language.is_english() && (wanted.is_empty() || wanted.contains(language.tag()))
        }) {
            let labels: Vec<Value> = missing_labels(language, &uses)
                .into_iter()
                .map(|missing| {
                    json!({
                        "text": missing.text, "used_by": missing.place, "count": missing.count
                    })
                })
                .collect();
            complete &= labels.is_empty() && language.untranslated().is_empty();
            checked.push(json!({
                "language": language.tag(),
                "labels": labels,
                "admin_texts": language.untranslated(),
            }));
        }
        Output::new(self.json).success(console, &json!({ "languages": checked }));
        Ok(if complete { 0 } else { 10 })
    }
}
