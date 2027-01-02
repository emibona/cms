//! LANG: the languages of the admin, its texts and the translated labels.

use laravel::container::Registrar;
use laravel::foundation::ServiceProvider;
use oxleaf::action::ErrorData;
use oxleaf::auth::{AdminLanguage, AssignmentInput, InviteUser, PanelLimit, Scope, UpdateAccount};
use oxleaf::schema::SchemaBuilder;
use oxleaf::testing::{BootFailure, Db, Fixture, TestApp, ux};
use oxleaf::{Error, Oxleaf};
use serde_json::{Value, json};

use crate::admin_support::boot;

/// The tags of `Boot.languages` for a visitor of the sign-in page.
async fn offered(app: &TestApp) -> Vec<String> {
    let response = app.request("GET", "/admin/login").send().await;
    boot(&response)["languages"]
        .as_array()
        .expect("languages")
        .iter()
        .map(|language| language["tag"].as_str().expect("a tag").to_owned())
        .collect()
}

/// `schema_describe` as `ada`, in a language.
#[allow(
    clippy::result_large_err,
    reason = "a read answers oxleaf::Error, whose fields are the public API"
)]
async fn described(app: &TestApp, language: Option<&str>) -> Result<Value, Error> {
    let input = language.map_or(json!({}), |language| json!({ "language": language }));
    let view = app
        .as_user("ada")
        .read_json("schema_describe", input)
        .await?;
    Ok(view["schema"].clone())
}

/// The label of a content type's field in a described schema.
fn field_label(schema: &Value, content_type: &str, field: &str) -> String {
    let of = |list: &Value, handle: &str| {
        list.as_array()
            .and_then(|items| items.iter().find(|item| item["handle"] == handle).cloned())
            .unwrap_or_else(|| panic!("no {handle}"))
    };
    let content_type = of(&schema["content_types"], content_type);
    of(&content_type["fields"], field)["label"]
        .as_str()
        .expect("a label is a string")
        .to_owned()
}

/// Why an app with the UX registration and `configure` does not boot.
async fn refused(configure: fn(&mut Oxleaf)) -> BootFailure {
    TestApp::builder()
        .configure(move |ox| {
            ux::configure(ox);
            configure(ox);
        })
        .try_build()
        .await
        .err()
        .expect("the boot fails")
}

/// The UX app with its seed, and `configure` on top of its registration.
async fn ux_with(configure: fn(&mut Oxleaf)) -> TestApp {
    TestApp::builder()
        .configure(move |ox| {
            ux::configure(ox);
            configure(ox);
        })
        .seed(Fixture::Ux)
        .build()
        .await
}

/// The path of the one problem of an input that names a language the site does not offer.
fn unknown_language_at(error: &Error) -> String {
    let ErrorData::ValidationFailed { problems } = &error.data else {
        panic!("a validation error expected: {error}");
    };
    assert_eq!(problems.len(), 1, "{problems:?}");
    assert_eq!(problems[0].key, "account.languageUnknown");
    problems[0].path.as_str().to_owned()
}

fn language(tag: &str) -> UpdateAccount {
    UpdateAccount {
        admin_language: Some(AdminLanguage::new(tag)),
        ..UpdateAccount::default()
    }
}

/// The admin language `session_get` reports for a user.
async fn language_of(app: &TestApp, user: &str) -> Value {
    let response = app
        .as_user(user)
        .request("GET", "/admin/account")
        .send()
        .await;
    boot(&response)["session"]["user"]["admin_language"].clone()
}

#[laravel::test]
async fn ac_lang_01_the_boot_payload_lists_the_languages_in_order() {
    oxleaf::testing::skip_unless_db!(Db::Sqlite);
    let app = TestApp::fixture(Fixture::Ux).await;

    assert_eq!(offered(&app).await, ["en", "nl"]);
}

#[laravel::test]
async fn ac_lang_02_a_site_without_the_call_offers_english_only() {
    let app = TestApp::builder()
        .configure(|ox| {
            ux::content_types(ox);
            ux::site_groups(ox);
            ux::roles(ox);
            ux::asset_settings(ox);
            ux::transforms(ox);
        })
        .seed(Fixture::Ux)
        .build()
        .await;

    let error = app
        .as_user("ada")
        .dispatch(language("nl"))
        .await
        .expect_err("Dutch is not offered");

    assert_eq!(unknown_language_at(&error), "admin_language");
    assert_eq!(offered(&app).await, ["en"]);
}

#[laravel::test]
async fn ac_lang_03_an_invalid_list_of_languages_stops_the_boot() {
    for (failure, expected) in [
        (
            refused(|ox| _ = ox.admin_languages([])).await,
            "admin_languages needs at least one language",
        ),
        (
            refused(|ox| _ = ox.admin_languages(["e"])).await,
            "the admin language \"e\" is not a language tag",
        ),
        (
            refused(|ox| _ = ox.admin_languages(["en", "EN"])).await,
            "the admin language \"en\" is listed twice",
        ),
        (
            refused(|ox| _ = ox.admin_languages(["en", "pl"])).await,
            "the admin language \"pl\" has no admin texts; register them with \
             ox.admin_texts(\"pl\", …)",
        ),
    ] {
        assert!(
            failure.message.contains(&format!("oxleaf: {expected}")),
            "{}",
            failure.message
        );
    }
}

#[laravel::test]
async fn ac_lang_04_a_regional_language_uses_the_texts_of_its_language() {
    let app = ux_with(|ox| _ = ox.admin_languages(["en-US", "nl-be"])).await;

    app.as_user("ada")
        .dispatch(language("NL-BE"))
        .await
        .expect("nl-BE is offered");

    assert_eq!(language_of(&app, "ada").await, "nl-BE");
    assert_eq!(offered(&app).await, ["en-US", "nl-BE"]);
}

#[laravel::test]
async fn ac_lang_05_the_browser_picks_the_language_without_a_session() {
    oxleaf::testing::skip_unless_db!(Db::Sqlite);
    async fn chosen(app: &TestApp, header: Option<&str>) -> Value {
        let request = app.request("GET", "/admin/login");
        let response = match header {
            Some(value) => request.header("accept-language", value).send().await,
            None => request.send().await,
        };
        boot(&response)["language"].clone()
    }
    let app = ux_with(|ox| _ = ox.admin_languages(["en", "nl", "nl-BE"])).await;

    for (header, expected) in [
        (Some("nl-NL,en;q=0.5"), "nl"),
        (Some("nl-BE"), "nl-BE"),
        (Some("fr, nl;q=0.4"), "nl"),
        (Some("nl;q=0, en;q=0.1"), "en"),
        (Some("fr"), "en"),
        (None, "en"),
    ] {
        assert_eq!(chosen(&app, header).await, expected, "{header:?}");
    }

    let app = ux_with(|ox| _ = ox.admin_languages(["en", "nl-BE"])).await;
    assert_eq!(chosen(&app, Some("nl")).await, "nl-BE");
}

#[laravel::test]
async fn ac_lang_06_a_language_that_is_offered_again_comes_back() {
    let english = ux_with(|ox| _ = ox.admin_languages(["en"])).await;
    assert_eq!(language_of(&english, "tess").await, "en");

    let both = TestApp::builder()
        .configure(ux::configure)
        .reuse(&english.store())
        .build()
        .await;
    assert_eq!(language_of(&both, "tess").await, "nl");
}

/// Tabs and picker groups with a text of their own and with none.
mod named {
    use oxleaf::prelude::*;

    #[derive(ContentType)]
    #[tabs(content = "Main", seo)]
    pub struct Page {
        pub title: String,
        pub blocks: Blocks<PageBlock>,
    }

    #[derive(BlockSet)]
    #[picker(layout = "Page layout", media)]
    pub enum PageBlock {
        #[picker(layout)]
        Hero(Hero),
        #[picker(media)]
        Photo(Photo),
    }

    #[derive(Block)]
    pub struct Hero {
        pub heading: String,
    }

    #[derive(Block)]
    pub struct Photo {
        pub caption: String,
    }
}

#[test]
fn ac_lang_10_a_tab_or_picker_group_without_a_text_has_its_humanized_handle() {
    let mut builder = SchemaBuilder::new();
    builder.content_type::<named::Page>();
    let schema = builder.build().expect("a valid schema").to_value();

    let page = &schema["content_types"][0];
    assert_eq!(
        page["tabs"],
        json!([
            { "handle": "content", "label": "Main" },
            { "handle": "seo", "label": "Seo" }
        ])
    );
    let groups = &page["fields"][1]["options"]["groups"];
    assert_eq!(groups[0]["label"], "Page layout");
    assert_eq!(groups[1]["label"], "Media");
}

#[laravel::test]
async fn ac_lang_13_schema_describe_translates_the_labels_on_request() {
    let app = TestApp::fixture(Fixture::Ux).await;

    let dutch = described(&app, Some("NL")).await.expect("Dutch");
    assert_eq!(field_label(&dutch, "article", "title"), "Titel");
    assert_eq!(field_label(&dutch, "settings", "site_name"), "Site name");
    let source = described(&app, None).await.expect("the source texts");
    assert_eq!(field_label(&source, "article", "title"), "Title");
    assert_eq!(field_label(&source, "settings", "site_name"), "Site name");

    let error = described(&app, Some("fr")).await.expect_err("French");
    assert_eq!(unknown_language_at(&error), "language");
}

/// A package that translates two labels to German.
struct German;

impl ServiceProvider for German {
    fn register(&self, app: &mut Registrar) {
        app.translations(laravel::embed!("tests/ac/schemas/lang"));
    }
}

#[laravel::test]
async fn ac_lang_15_a_label_is_looked_up_along_the_chain_then_in_the_fallback() {
    let app = TestApp::builder()
        .configure(|ox| {
            ux::configure(ox);
            ox.admin_languages(["en", "de-AT"]);
            ox.admin_texts("de", r#"{ "leaf.save": "Speichern" }"#);
        })
        .seed(Fixture::Ux)
        .provider(German)
        .lang("de", r#"{ "Title": "Titel" }"#)
        .lang("nl", r#"{ "Pages": "Pagina's", "News": "Nieuws" }"#)
        .env("APP_FALLBACK_LOCALE", "nl")
        .build()
        .await;

    let schema = described(&app, Some("de-AT")).await.expect("de-AT");
    assert_eq!(field_label(&schema, "article", "title"), "Titel");
    let panels: Vec<&str> = schema["panels"][0]["sections"]
        .as_array()
        .expect("sections")
        .iter()
        .flat_map(|section| section["panels"].as_array().expect("panels"))
        .filter_map(|panel| panel["label"].as_str())
        .collect();
    assert!(panels.contains(&"Neues"), "{panels:?}");
    assert!(panels.contains(&"Pagina's"), "{panels:?}");
    // No file translates it.
    assert_eq!(field_label(&schema, "settings", "site_name"), "Site name");

    // English labels are their source texts, whatever the app falls back to.
    let english = described(&app, Some("en")).await.expect("en");
    assert_eq!(field_label(&english, "article", "title"), "Title");
}

#[laravel::test]
async fn ac_lang_18_labels_need_no_lang_directory_and_the_locale_of_the_app_stays() {
    let app = ux_with(|ox| _ = ox.admin_languages(["en", "nl"])).await;

    let locale = app.scope(async || laravel::lang::locale()).await;

    assert_eq!(locale, "en");
}

#[laravel::test]
async fn ac_lang_19_the_texts_of_a_language_are_served_by_their_digest() {
    oxleaf::testing::skip_unless_db!(Db::Sqlite);
    let app = TestApp::fixture(Fixture::Ux).await;
    let login = app.request("GET", "/admin/login").send().await;
    let languages = boot(&login)["languages"].clone();
    let [english, dutch] = [0, 1].map(|index| {
        languages[index]["texts"]
            .as_str()
            .expect("a URL")
            .to_owned()
    });

    let texts = app.request("GET", &dutch).send().await;
    assert_eq!(texts.status, 200);
    assert_eq!(
        texts.header("cache-control"),
        Some("public, max-age=31536000, immutable")
    );
    let gzip = app
        .request("GET", &dutch)
        .header("accept-encoding", "gzip")
        .send()
        .await;
    assert_eq!(gzip.header("content-encoding"), Some("gzip"));
    assert!(gzip.body.len() * 2 < texts.body.len());
    let body: Value = serde_json::from_str(&texts.text()).expect("JSON");
    assert_eq!(body["leaf.save"], "Opslaan");
    let source = app.request("GET", &english).send().await;
    let source: Value = serde_json::from_str(&source.text()).expect("JSON");
    let keys = |texts: &Value| -> Vec<String> {
        texts
            .as_object()
            .expect("an object")
            .keys()
            .cloned()
            .collect()
    };
    assert_eq!(keys(&body), keys(&source));

    let stale = app.request("GET", "/admin/texts/nl-0.json").send().await;
    assert_eq!(stale.status, 200);
    assert_eq!(stale.header("cache-control"), Some("no-store"));
    assert_eq!(stale.text(), texts.text());
    let unknown = app.request("GET", "/admin/texts/fr-0.json").send().await;
    assert_eq!(unknown.status, 404);
}

/// The texts an app serves for a language.
async fn texts(app: &TestApp, tag: &str) -> Value {
    let url = format!("/admin/texts/{tag}-0.json");
    let response = app.request("GET", &url).send().await;
    serde_json::from_str(&response.text()).expect("JSON")
}

#[laravel::test]
async fn ac_lang_20_a_site_adds_a_language_and_overrides_single_texts() {
    let app = ux_with(|ox| {
        ox.admin_languages(["en", "pl", "nl"]);
        ox.admin_texts("pl", r#"{ "leaf.save": "Zapisz" }"#);
        ox.admin_texts("nl", r#"{ "leaf.save": "Bewaren" }"#);
    })
    .await;

    let polish = texts(&app, "pl").await;
    assert_eq!(polish["leaf.save"], "Zapisz");
    assert_eq!(polish["common.cancel"], "Cancel");
    let dutch = texts(&app, "nl").await;
    assert_eq!(dutch["leaf.save"], "Bewaren");
    assert_eq!(dutch["common.cancel"], "Annuleren");
}

#[laravel::test]
async fn ac_lang_21_texts_that_do_not_fit_are_left_out_and_other_json_stops_the_boot() {
    for failure in [
        refused(|ox| _ = ox.admin_texts("pl", "[]")).await,
        refused(|ox| _ = ox.admin_texts("pl", r#"{"leaf.save": 1}"#)).await,
    ] {
        assert!(
            failure
                .message
                .contains("oxleaf: the admin texts for \"pl\" are not a JSON object of texts"),
            "{}",
            failure.message
        );
    }

    let app = ux_with(|ox| {
        ox.admin_languages(["en", "pl"]);
        ox.admin_texts(
            "pl",
            r#"{ "gone.key": "x", "list.empty": "Brak {name}", "leaf.save": "Zapisz" }"#,
        );
    })
    .await;
    let polish = texts(&app, "pl").await;
    assert_eq!(polish["list.empty"], texts(&app, "en").await["list.empty"]);
    assert_eq!(polish["leaf.save"], "Zapisz");
    assert!(polish.get("gone.key").is_none());
}

#[laravel::test]
async fn ac_lang_23_a_mail_is_complete_in_a_language_with_one_text() {
    let app = ux_with(|ox| {
        ox.admin_languages(["en", "nl", "pl"]);
        ox.admin_texts(
            "pl",
            r#"{ "mail.invitation.subject": "Zaproszenie do {app}" }"#,
        );
    })
    .await;

    for (tag, email) in [("nl", "nieuw@oxleaf.test"), ("pl", "nowy@oxleaf.test")] {
        app.as_user("ada")
            .dispatch(InviteUser {
                name: "Nowa Osoba".to_owned(),
                email: email.to_owned(),
                admin_language: Some(AdminLanguage::new(tag)),
                assignments: vec![AssignmentInput {
                    role: "viewer".to_owned(),
                    scope: Scope::SiteGroup("demo".to_owned()),
                    panels: PanelLimit::All,
                }],
            })
            .await
            .expect("ada invites");
    }

    let mails = app.mailbox();
    assert_eq!(mails[0].subject, "Je bent uitgenodigd voor Oxleaf");
    assert_eq!(mails[1].subject, "Zaproszenie do Oxleaf");
    assert!(
        mails[1].text.starts_with("Hi Nowa Osoba, you've been"),
        "{}",
        mails[1].text
    );
    assert_eq!(mails[1].links.len(), 1);
}

#[laravel::test]
async fn ac_lang_29_the_check_lists_what_a_language_lacks() {
    let app = TestApp::builder()
        .configure(ux::configure)
        .lang("nl", r#"{ "Title": "Titel", "Site name": "" }"#)
        .build()
        .await;

    let output = app.command(&["oxleaf:lang:check", "--json"]).await;

    assert_eq!(output.exit_code, 10, "{}", output.stderr);
    let report: Value = serde_json::from_str(&output.stdout).expect("JSON");
    let languages = report["languages"].as_array().expect("languages");
    assert_eq!(
        languages.len(),
        1,
        "English needs no translations: {report}"
    );
    assert_eq!(languages[0]["language"], "nl");
    assert_eq!(languages[0]["admin_texts"], json!([]));
    let labels = languages[0]["labels"].as_array().expect("labels");
    let site_name = labels
        .iter()
        .find(|label| label["text"] == "Site name")
        .expect("an empty translation is missing");
    assert_eq!(site_name["used_by"], "settings.site_name");
    assert_eq!(site_name["count"], 1);
    // The fixture translates it as a package does.
    assert!(
        labels.iter().all(|label| label["text"] != "News"),
        "{report}"
    );

    let unknown = app
        .command(&["oxleaf:lang:check", "--language", "fr"])
        .await;
    assert_eq!(unknown.exit_code, 2);
}
