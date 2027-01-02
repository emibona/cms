//! The resource descriptions: their boot checks, `resource_describe`, `audit_actor_list` and the
//! loader of the core resource screens.

use oxleaf::prelude::*;
use oxleaf::testing::{BootFailure, Fixture, TestApp};
use serde_json::{Value, json};

use crate::admin_support::{get, id, kind, page, post};
use crate::publish::save_now;
use crate::schemas::broken::{self, BrokenWith, Zeta};

/// The boot of the UX fixture with the extension `E`.
async fn boot_with<E: Extension>() -> Result<TestApp, BootFailure> {
    TestApp::builder()
        .configure(|ox| {
            oxleaf::testing::ux::configure(ox);
            ox.extension::<E>();
        })
        .seed(Fixture::Ux)
        .try_build()
        .await
}

/// The message of a boot of the UX fixture with `E` that fails.
async fn boot_failure<E: Extension>() -> String {
    boot_with::<E>()
        .await
        .err()
        .expect("the boot fails")
        .message
}

fn assert_contains(message: &str, part: &str) {
    assert!(message.contains(part), "{part:?} is not in: {message}");
}

/// `resource_describe` as a fixture user.
async fn describe(app: &TestApp, user: &str) -> Value {
    let response = post(
        app,
        Some(user),
        "/admin/api/reads/resource_describe",
        json!({}),
    )
    .await;
    assert_eq!(response.status, 200, "{}", response.text());
    response.json()["data"].clone()
}

fn handles(described: &Value) -> Vec<String> {
    described["resources"]
        .as_array()
        .expect("resources")
        .iter()
        .map(|resource| resource["handle"].as_str().unwrap_or_default().to_owned())
        .collect()
}

fn resource<'a>(described: &'a Value, handle: &str) -> &'a Value {
    described["resources"]
        .as_array()
        .expect("resources")
        .iter()
        .find(|resource| resource["handle"] == handle)
        .unwrap_or_else(|| panic!("no resource {handle}"))
}

#[laravel::test]
async fn ac_ares_03_an_unknown_read_or_action_stops_the_boot() {
    let read = boot_failure::<BrokenWith<{ broken::UNKNOWN_READ }>>().await;
    let action = boot_failure::<BrokenWith<{ broken::UNKNOWN_ACTION }>>().await;

    assert_contains(
        &read,
        "resource broken.items: unknown read broken_nope_list",
    );
    assert_contains(
        &action,
        "resource broken.items: unknown action broken_nope_create",
    );
}

#[laravel::test]
async fn ac_ares_04_an_index_read_that_is_not_paged_stops_the_boot() {
    let message = boot_failure::<BrokenWith<{ broken::NOT_PAGED }>>().await;

    assert_contains(&message, "index read broken_item_get is not paged");
}

#[laravel::test]
async fn ac_ares_05_a_misspelled_member_or_input_stops_the_boot() {
    let member = boot_failure::<BrokenWith<{ broken::BAD_MEMBER }>>().await;
    let input = boot_failure::<BrokenWith<{ broken::BAD_INPUT }>>().await;

    assert_contains(&member, "nmae is not a member of broken_item_list");
    assert_contains(&input, "colour is not an input of broken_item_create");
}

#[laravel::test]
async fn ac_ares_06_names_and_rich_text_stop_the_boot() {
    let name = boot_failure::<BrokenWith<{ broken::BAD_NAME }>>().await;
    let duplicate = boot_failure::<BrokenWith<{ broken::DUPLICATE }>>().await;
    let rich_text = boot_failure::<BrokenWith<{ broken::RICH_TEXT }>>().await;

    assert_contains(&name, "invalid resource name");
    assert_contains(&duplicate, "duplicate resource");
    assert_contains(
        &rich_text,
        "field type rich-text is not allowed in a resource form",
    );
}

#[laravel::test]
async fn a_resource_with_a_valid_struct_field_boots() {
    boot_with::<BrokenWith<{ broken::VALID_STRUCT }>>()
        .await
        .unwrap_or_else(|failure| panic!("{}", failure.message));
}

#[laravel::test]
async fn ac_ares_25_nested_fields_key_inputs_control_inputs_options_and_references_are_checked() {
    let nested_rich_text = boot_failure::<BrokenWith<{ broken::NESTED_RICH_TEXT }>>().await;
    let nested_input = boot_failure::<BrokenWith<{ broken::NESTED_BAD_INPUT }>>().await;
    let key_input = boot_failure::<BrokenWith<{ broken::BAD_KEY_INPUT }>>().await;
    let control_input = boot_failure::<BrokenWith<{ broken::BAD_CONTROL_INPUT }>>().await;
    let options_member = boot_failure::<BrokenWith<{ broken::BAD_OPTIONS_MEMBER }>>().await;
    let unknown_enum = boot_failure::<BrokenWith<{ broken::UNKNOWN_ENUM }>>().await;
    let create_needs = boot_failure::<BrokenWith<{ broken::CREATE_NEEDS }>>().await;
    let row_in_detail = boot_failure::<BrokenWith<{ broken::ROW_IN_DETAIL }>>().await;
    let record_in_index = boot_failure::<BrokenWith<{ broken::RECORD_IN_INDEX }>>().await;

    assert_contains(
        &nested_rich_text,
        "field type rich-text is not allowed in a resource form",
    );
    assert_contains(
        &nested_input,
        "tags.colour is not an input of broken_item_create",
    );
    assert_contains(&key_input, "id is not an input of broken_item_get");
    assert_contains(
        &control_input,
        "colour is not an input of broken_item_create",
    );
    assert_contains(&options_member, "title is not a member of broken_item_list");
    assert_contains(&unknown_enum, "unknown enum family colour");
    assert_contains(&create_needs, "is not a need of broken_item_create");
    assert_contains(
        &row_in_detail,
        "row member name is read by a control without a row",
    );
    assert_contains(
        &record_in_index,
        "record member name is read by a control outside a detail",
    );
}

#[laravel::test]
async fn ac_ares_07_an_extension_names_any_read_but_only_its_own_actions() {
    let filter = boot_with::<BrokenWith<{ broken::LEAF_FILTER }>>().await;
    let control = boot_failure::<BrokenWith<{ broken::LEAF_DELETE }>>().await;

    let app = filter.unwrap_or_else(|failure| panic!("the first app boots: {}", failure.message));
    let described = describe(&app, "ada").await;
    let items = resource(&described, "broken.items");
    assert_eq!(items["index"]["filters"][0]["key"], "leaf");
    assert_eq!(
        items["index"]["filters"][0]["options"]["read"]["name"],
        "leaf_search"
    );
    assert_contains(&control, "action leaf_delete belongs to another namespace");
}

#[laravel::test]
async fn a_resource_that_passes_the_checks_boots_and_is_described_after_the_core_ones() {
    let app = TestApp::builder()
        .configure(|ox| {
            oxleaf::testing::ux::configure(ox);
            ox.extension::<broken::Broken>();
            ox.extension::<Zeta>();
        })
        .seed(Fixture::Ux)
        .build()
        .await;

    let described = describe(&app, "ada").await;

    assert_eq!(
        handles(&described),
        [
            "users",
            "roles",
            "tokens",
            "audit",
            "redirects",
            "trash",
            "broken.items",
            "zeta.notes"
        ]
    );
    let items = resource(&described, "broken.items");
    assert_eq!(items["namespace"], "broken");
    assert_eq!(items["scope"], "install");
    assert_eq!(items["fault"], "resource.load");
    assert_eq!(
        items["paths"],
        json!({ "index": "/broken/items", "create": null, "detail": "/broken/items/{id}" })
    );
    assert_eq!(
        items["screens"],
        json!({ "index": "resource.index", "create": null, "detail": "resource.detail" })
    );
    assert_eq!(items["needs"], json!(["capability:broken.items.view"]));
    assert_eq!(
        items["index"]["columns"][0]["header"],
        json!({ "text": "Name" })
    );
    let namespaces: Vec<&Value> = described["nav"]
        .as_array()
        .expect("nav")
        .iter()
        .map(|group| &group["namespace"])
        .collect();
    assert_eq!(namespaces, [&json!("broken"), &json!("zeta")]);
    assert_eq!(
        described["extensions"],
        json!([
            { "namespace": "broken", "label": { "text": "Broken" } },
            { "namespace": "zeta", "label": { "text": "Zeta" } }
        ])
    );
    assert_eq!(
        described["labels"]["capabilities"]["broken.items.view"],
        json!({ "text": "View items" })
    );

    let document = get(&app, Some("ada"), "/admin/broken/items").await;
    assert_eq!(document.status, 200);
    let state = page(&document);
    assert_eq!(state["view"], "resource.index");
    assert_eq!(state["props"]["resource"], "broken.items");
    assert_eq!(state["props"]["data"]["rows"]["total"], 2);
    let record = get(&app, Some("ada"), "/admin/broken/items/i1").await;
    assert_eq!(record.status, 200);
    assert_eq!(page(&record)["props"]["data"]["record"]["id"], "i1");
    assert_eq!(
        get(&app, Some("eddie"), "/admin/broken/items").await.status,
        403
    );
}

#[laravel::test]
async fn ac_ares_18_the_core_resources_each_user_may_see() {
    let app = TestApp::fixture(Fixture::Ux).await;

    let mut seen = Vec::new();
    for user in ["ada", "paula", "eddie", "nora"] {
        let described = describe(&app, user).await;
        for entry in described["resources"].as_array().expect("resources") {
            assert_eq!(
                entry["namespace"],
                Value::Null,
                "{user}: {}",
                entry["handle"]
            );
            assert_eq!(entry["nav"], false, "{user}: {}", entry["handle"]);
        }
        seen.push(handles(&described));
    }

    assert_eq!(
        seen[0],
        ["users", "roles", "tokens", "audit", "redirects", "trash"]
    );
    assert_eq!(seen[1], ["tokens", "redirects", "trash"]);
    assert_eq!(seen[2], ["tokens", "redirects"]);
    assert_eq!(seen[3], ["tokens", "redirects"]);
}

#[laravel::test]
async fn ac_ares_19_the_core_screens_load_through_the_resource_loader() {
    let app = TestApp::fixture(Fixture::Ux).await;
    let paula = id(&app, "user.paula");

    let users = get(&app, Some("ada"), "/admin/users").await;
    let detail = get(
        &app,
        Some("ada"),
        &format!("/admin/users/{paula}?tab=tokens"),
    )
    .await;
    let role = get(&app, Some("ada"), "/admin/roles/editor").await;
    let redirects = get(&app, Some("ada"), "/admin/sites/demo-en/redirects").await;

    for response in [&users, &detail, &role, &redirects] {
        assert_eq!(response.status, 200, "{}", response.text());
    }
    let (users, detail, role, redirects) =
        (page(&users), page(&detail), page(&role), page(&redirects));
    assert_eq!(users["view"], "resource.index");
    assert_eq!(detail["view"], "resource.detail");
    assert_eq!(role["view"], "resource.detail");
    assert_eq!(redirects["view"], "resource.index");
    assert_eq!(users["props"]["data"]["rows"]["total"], 8);
    assert_eq!(
        detail["props"]["data"]["record"]["email"],
        "paula@oxleaf.test"
    );
    let tokens = detail["props"]["data"]["related"]["tokens"]["items"]
        .as_array()
        .expect("the related tokens");
    assert_eq!(tokens.len(), 1);
    assert_eq!(tokens[0]["name"], "Content agent");
    assert_eq!(role["props"]["data"]["record"]["handle"], "editor");
    assert_eq!(redirects["props"]["data"]["rows"]["total"], 2);
}

#[laravel::test]
async fn a_resource_screen_ignores_an_invalid_page_or_filter_value() {
    let app = TestApp::fixture(Fixture::Ux).await;

    let all = get(&app, Some("ada"), "/admin/audit").await;
    assert_eq!(all.status, 200, "{}", all.text());
    let all_total = page(&all)["props"]["data"]["rows"]["total"].clone();
    assert_eq!(all_total, 10);

    for path in [
        "/admin/audit?page=x",
        "/admin/audit?page=0",
        "/admin/audit?page=5000000000",
        "/admin/audit?action=bogus",
        "/admin/audit?action=gate.nope",
        "/admin/audit?site=bogus",
    ] {
        let response = get(&app, Some("ada"), path).await;
        assert_eq!(response.status, 200, "{path}: {}", response.text());
        let view = page(&response);
        assert_eq!(view["view"], "resource.index", "{path}");
        assert_eq!(
            view["props"]["data"]["rows"]["total"], all_total,
            "{path}: an ignored filter keeps every row"
        );
    }
    for path in [
        "/admin/users?page=x",
        "/admin/trash?page=x",
        "/admin/trash?group=bogus",
    ] {
        let response = get(&app, Some("ada"), path).await;
        assert_eq!(response.status, 200, "{path}: {}", response.text());
        assert_eq!(page(&response)["view"], "resource.index", "{path}");
    }

    let valid = get(
        &app,
        Some("ada"),
        "/admin/audit?page=1&action=created&site=demo-en&actor_type=person",
    )
    .await;
    assert_eq!(valid.status, 200, "{}", valid.text());
    let valid_view = page(&valid);
    assert_eq!(valid_view["view"], "resource.index");
    assert_eq!(
        valid_view["props"]["data"]["rows"]["total"], 2,
        "a valid filter narrows the rows"
    );

    let trash = get(
        &app,
        Some("ada"),
        "/admin/trash?page=1&kind=asset&group=demo",
    )
    .await;
    assert_eq!(trash.status, 200, "{}", trash.text());
    assert_eq!(page(&trash)["view"], "resource.index");

    // An audit code of a registered extension is a valid filter value.
    let extension = crate::schemas::mini_note_ext::build().await;
    let response = get(
        &extension,
        Some("mia"),
        "/admin/audit?page=1&action=gate.report_filed",
    )
    .await;
    assert_eq!(response.status, 200, "{}", response.text());
    assert_eq!(page(&response)["view"], "resource.index");
}

#[laravel::test]
async fn ac_ares_20_audit_actor_list_lists_users_by_name_then_their_tokens() {
    let app = TestApp::fixture(Fixture::Ux).await;
    let contract: Value = serde_json::from_str(
        &std::fs::read_to_string(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../admin/tests/fixtures/contract.gen.json"
        ))
        .expect("the generated contract"),
    )
    .expect("the contract is JSON");

    let ada = post(
        &app,
        Some("ada"),
        "/admin/api/reads/audit_actor_list",
        json!({}),
    )
    .await;
    let paula = post(
        &app,
        Some("paula"),
        "/admin/api/reads/audit_actor_list",
        json!({}),
    )
    .await;

    assert!(contract["reads"].get("audit_actor_list").is_some());
    assert_eq!(ada.status, 200, "{}", ada.text());
    let items = ada.json()["data"]["items"]
        .as_array()
        .expect("items")
        .clone();
    assert_eq!(items.len(), 9);
    let users: Vec<&Value> = items.iter().take(8).collect();
    assert!(users.iter().all(|item| item["kind"] == "user"));
    assert_eq!(users[0]["label"], "Ada Admin");
    let mut names: Vec<String> = users
        .iter()
        .map(|item| item["label"].as_str().unwrap_or_default().to_lowercase())
        .collect();
    let in_order = names.clone();
    names.sort();
    assert_eq!(in_order, names, "the users are ordered by name");
    assert_eq!(
        items[8],
        json!({ "value": id(&app, "token.contentAgent"), "label": "Content agent (Paula Publisher)", "kind": "token" })
    );
    assert_eq!(paula.status, 403);
    assert_eq!(kind(&paula), "permission_denied");
}

#[laravel::test]
async fn audit_actor_list_reads_every_token_in_one_statement() {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    let app = TestApp::fixture(Fixture::Ux).await;
    let counted = Arc::new(AtomicUsize::new(0));
    let counting = Arc::clone(&counted);
    app.scope(async move || {
        laravel::db::listen(move |query| {
            if query.sql.contains("oxleaf_tokens") {
                counting.fetch_add(1, Ordering::SeqCst);
            }
        });
    })
    .await;

    let before = counted.load(Ordering::SeqCst);
    let response = post(
        &app,
        Some("ada"),
        "/admin/api/reads/audit_actor_list",
        json!({}),
    )
    .await;

    assert_eq!(response.status, 200, "{}", response.text());
    // One statement for the tokens of all eight users, not one per user.
    assert_eq!(counted.load(Ordering::SeqCst) - before, 1);
}

#[laravel::test]
async fn ac_ares_21_the_tokens_trash_and_redirects_descriptions() {
    let app = TestApp::fixture(Fixture::Ux).await;

    let described = describe(&app, "ada").await;

    let tokens = resource(&described, "tokens");
    let create = &tokens["index"]["header_controls"][0];
    assert_eq!(create["kind"], "dispatch");
    assert_eq!(create["action"], "token_create");
    assert_eq!(create["result"]["member"], "secret");
    let trash = resource(&described, "trash");
    let restore = &trash["index"]["row_controls"][0];
    assert_eq!(restore["by"]["member"], "kind");
    assert_eq!(
        restore["by"]["actions"],
        json!({ "leaf": "leaf_restore", "asset": "asset_restore" })
    );
    let redirects = resource(&described, "redirects");
    assert_eq!(redirects["scope"], "site");
    assert_eq!(redirects["paths"]["index"], "/sites/{site}/redirects");
}

/// A screen of the admin through the screens endpoint, as a fixture user: the screen's props.
async fn screen_props(app: &TestApp, user: &str, screen: &str, body: Value) -> Value {
    let response = post(
        app,
        Some(user),
        &format!("/admin/api/screens/{screen}"),
        body,
    )
    .await;
    assert_eq!(response.status, 200, "{}", response.text());
    response.json()["data"]["props"].clone()
}

#[laravel::test]
async fn empty_trash_counts_the_whole_trash_whatever_the_filters_show() {
    let app = TestApp::fixture(Fixture::Ux).await;

    let described = describe(&app, "ada").await;
    let assets = screen_props(
        &app,
        "ada",
        "trash",
        json!({ "params": {}, "query": { "kind": "asset" } }),
    )
    .await;
    let nothing = screen_props(
        &app,
        "ada",
        "trash",
        json!({ "params": {}, "query": { "q": "no such item" } }),
    )
    .await;
    let paula = screen_props(&app, "paula", "trash", json!({ "params": {}, "query": {} })).await;

    // UX 5.27 flow 2: "Empty trash" removes every item, install-wide, whatever the filters show,
    // so its confirmation and its disabled state count the whole trash, not the filtered rows.
    let empty = &resource(&described, "trash")["index"]["header_controls"][0];
    assert_eq!(empty["action"], "trash_empty");
    assert_eq!(
        empty["confirm"]["text"]["args"]["n"],
        json!({ "data": "trash_total" })
    );
    assert_eq!(
        empty["disabled_when"]["when"],
        json!({ "eq": [{ "data": "trash_total" }, 0] })
    );
    assert_eq!(assets["data"]["rows"]["total"], 1);
    assert_eq!(assets["data"]["trash_total"], 2);
    assert_eq!(nothing["data"]["rows"]["total"], 0);
    assert_eq!(nothing["data"]["trash_total"], 2);
    // Only a holder of `trash.empty` sees the button, and only it learns the install-wide count.
    assert_eq!(paula["data"]["rows"]["total"], 2);
    assert_eq!(paula["data"].get("trash_total"), None);
}

#[laravel::test]
async fn the_trash_uses_the_current_sites_title_and_keeps_the_fallback() {
    let app = TestApp::fixture(Fixture::Ux).await;
    let services = id(&app, "leaf.services");
    let old_promo = id(&app, "leaf.oldPromo");
    let hello = id(&app, "leaf.helloOxleaf");

    app.as_user("ada")
        .dispatch_json("leaf_delete", json!({ "leaf": services }))
        .await
        .expect("ada deletes Services");
    save_now(
        &app,
        "ada",
        "leaf.helloOxleaf",
        "demo-nl",
        json!({ "title": "" }),
    )
    .await;
    app.as_user("ada")
        .dispatch_json("leaf_delete", json!({ "leaf": hello }))
        .await
        .expect("ada deletes Hello Oxleaf");
    let changed = post(
        &app,
        Some("ada"),
        "/admin/api/session/ui-state",
        json!({ "last_site": "demo-nl" }),
    )
    .await;
    assert_eq!(changed.status, 200, "{}", changed.text());

    let props = screen_props(&app, "ada", "trash", json!({ "params": {}, "query": {} })).await;
    let rows = props["data"]["rows"]["items"]
        .as_array()
        .expect("the trash rows");
    let row = |id: &str| {
        rows.iter()
            .find(|row| row["id"] == id)
            .unwrap_or_else(|| panic!("no trash row {id}"))
    };

    assert_eq!(row(&services)["label"], "Diensten");
    assert_eq!(row(&old_promo)["label"], "Old promo");
    assert_eq!(row(&hello)["label"], "Hello Oxleaf");

    let described = describe(&app, "ada").await;
    let restore = &resource(&described, "trash")["index"]["row_controls"][0];
    assert_eq!(restore["success"]["toast"]["key"], "trash.restored");
    assert_eq!(
        restore["success"]["toast"]["args"]["item"],
        json!({ "row": "label" })
    );

    let listed = app
        .as_user("ada")
        .read_json("trash_list", json!({}))
        .await
        .expect("the trash list");
    let listed_services = listed["items"]
        .as_array()
        .expect("the trash list items")
        .iter()
        .find(|item| item["id"] == services)
        .expect("Services in the trash list");
    assert_eq!(listed_services["label"], "Services");
}

#[laravel::test]
async fn a_partial_reload_of_a_detail_answers_only_the_named_members_of_data() {
    let app = TestApp::fixture(Fixture::Ux).await;
    let paula = id(&app, "user.paula");

    let props = screen_props(
        &app,
        "ada",
        "user.detail",
        json!({ "params": { "userId": paula }, "query": { "tab": "tokens" }, "only": ["related"] }),
    )
    .await;

    // admin-resources.md 5.3 step 5: `only` selects members of `data`; the router merges them
    // into the shown `data` (admin-architecture.md 4.5).
    assert_eq!(props["resource"], "users");
    let data = props["data"].as_object().expect("data");
    assert_eq!(data.keys().collect::<Vec<_>>(), ["related"]);
    let tokens = props["data"]["related"]["tokens"]["items"]
        .as_array()
        .expect("the related tokens");
    assert_eq!(tokens.len(), 1);
    assert_eq!(tokens[0]["name"], "Content agent");
}
