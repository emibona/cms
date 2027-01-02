# Changelog

What changes for people who use Oxleaf, newest first. The crates and the npm packages share one
version. The notes of the alpha versions are on
[GitHub](https://github.com/oxleaf/cms/releases).

## Unreleased

### Upgrading from 0.1.0-beta.4

- A label in Rust is now one text, and its translations are in `lang/<language>.json`. Run [`node labels-to-lang.mjs <site directory>`](https://github.com/oxleaf/cms/blob/main/scripts/labels-to-lang.mjs) once: it converts your code, writes the translations and prints what you must convert by hand. Then remove leftover imports of `Label`.
- Read what the script prints before you build: a pair such as `("Chargeback", "Terugboeking")` in an array, or passed to a function of your own, is yours to convert. Add its translation to `lang/nl.json` as well.
- List the languages of your admin in `src/oxleaf.rs` with `ox.admin_languages(["en", "nl"])`; the script adds it. Without it the admin is in English only.
- Bring `lang/` along when you deploy, next to `public/` and `resources/views/`. In the starter's `Dockerfile` that is `COPY lang ./lang`.
- Run `oxleaf:schema:snapshot`. The old snapshot file still reads, and the change of form is no schema change.
- In an extension, `label()` returns `&'static str`, a text of an admin screen is one string instead of a pair, and the service provider registers the translations with `app.translations(laravel::embed!("lang"))`.
- `AdminLanguage` is a language tag instead of an enum: compare `language.as_str()` with `"nl"` instead of matching on `AdminLanguage::Nl`. It is not `Copy`, and `AdminLanguage::new("nl")` makes one. `InviteUser.admin_language` is an `Option`.
- Smaller changes in Rust: `Text::source()` replaces `Text::en()` and `Text::nl()`; `RegisteredRole::label()` and `description()` take no language; `language()` of the invitation and password reset mails returns a reference; `SchemaDescribe` has a field `language`; `RoleError::UnknownLanguage` is gone.
- An invitation, and `oxleaf:user` without `--language`, use the first language of the admin instead of English.
- The extension namespace `texts` is reserved.
- `schema_describe` and `extension_list` give each label as a string. Pass `language` to `schema_describe` for translated labels.

### Admin languages

- Offer the admin in any language. Oxleaf ships English and Dutch; add another one, or change single texts, with `ox.admin_texts("pl", include_str!("pl.json"))`. Texts you leave out are shown in English.
- `oxleaf:lang:check` lists the labels and admin texts that a language lacks.
- A missing translation no longer stops the boot: the label shows its source text.
- The names of the default roles and of the SEO fields are translated to Dutch.

### Fixed

- The check before a delete no longer runs a query for every page that refers to the page.
- A page, category or asset with more than 1,000 usages shows its usages on SQLite, and a delete says where it is used. Before, both gave an internal error.
- The address that `cargo run` prints opens the site: outside production, `http://127.0.0.1:8000` goes to `http://localhost:8000`.
- The main navigation of the starter has a Dutch label for screen readers on a Dutch site. Existing sites: add `menu.main` to `resources/strings/` and use it in `MainMenu`.
- The log no longer holds the secret address of a file in the trash when the asset disk fails.
- An image size that was being made while its asset was deleted for good is deleted too. Before, it stayed on the public disk.
- The screen for a new page no longer tells a user without edit rights on a site whether the parent page exists there.
- A site that is removed from the registration no longer makes every page answer 503 when one of its pages had a scheduled unpublish. The schedule waits, and runs when the site returns.
- A page is taken offline at its scheduled time, also when another page has taken the new address that was waiting for it. Before, the page stayed scheduled and every site answered 503.
- When deleting several assets, "Try again" keeps keyboard focus and files known to be in use stay visible during the check.

## 0.1.0-beta.4

This beta gives the admin a new look and makes it work on a phone and a tablet.

### Upgrading from 0.1.0-beta.3

- Set `oxleaf = "=0.1.0-beta.4"` and use `0.1.0-beta.4` for `@oxleaf/core` and your Vue or React adapter. There are no database migrations, and your code needs no changes.
- Check `APP_NAME` in your environment. The sign-in screen, invitations and password mails now show that name instead of "Oxleaf". Without a name of your own they still say "Oxleaf" ([#107](https://github.com/oxleaf/cms/pull/107)).
- Fields you declared with `width = "half"` now share a row where the form is wide enough. Before, the admin ignored that option ([#107](https://github.com/oxleaf/cms/pull/107)).

### Admin

- The whole admin has a new design, in a light and a dark theme ([#107](https://github.com/oxleaf/cms/pull/107)).
- Use the admin on a phone or a tablet, from 320 pixels wide. The sidebar becomes a menu, lists fit the screen, and on a phone the editor's buttons stay at the bottom ([#107](https://github.com/oxleaf/cms/pull/107)).
- The sidebar starts with the site you are working on, with a link that opens it ([#107](https://github.com/oxleaf/cms/pull/107)).
- Click an image in a field to edit it without leaving the page: focal point, file name, folder, alt text and credit ([#107](https://github.com/oxleaf/cms/pull/107)).
- Alt text shows one site at a time, starting with the current one. A menu switches to the other sites and marks where the text is missing ([#107](https://github.com/oxleaf/cms/pull/107)).
- Add missing alt texts one after another: "Save and next" in the asset library goes to the next image without one ([#107](https://github.com/oxleaf/cms/pull/107)).
- Sort the asset library by date, name or size, and undo moving files or putting them in the trash ([#107](https://github.com/oxleaf/cms/pull/107)).
- A list of short rows, such as opening hours, can be edited as a table: add `table` to the field, as in `#[field(table, max = 50)]`. Enter goes to the row below and adds one at the end; on a phone the rows are cards. Stored values stay the same and there is no migration ([#85](https://github.com/oxleaf/cms/pull/85), [#107](https://github.com/oxleaf/cms/pull/107)).
- When an item cannot be restored from the trash because its path is taken, the message names the item, the path and the site ([#107](https://github.com/oxleaf/cms/pull/107)).
- A resource screen ignores a page or filter value in its URL that it does not know, such as `?page=x` or `?action=bogus`, and shows the list instead of an error ([#104](https://github.com/oxleaf/cms/pull/104)).
- The trash uses the title from your last used site, falling back to the first site's title when there is none ([#105](https://github.com/oxleaf/cms/pull/105)).

### For developers

- Give a panel its own icon with `Panel::icon`, and the resource of an extension with `Resource::icon`, by [Lucide](https://lucide.dev/icons) name. A list panel without one takes the icon of its content type. The admin has a [fixed set](https://github.com/oxleaf/cms/blob/main/admin/src/ui/contentIcons.ts); a name outside it shows the default icon ([#107](https://github.com/oxleaf/cms/pull/107)).

### Permissions

- Someone who may only translate can save part of a field group over the CLI or MCP. Before, Oxleaf refused the save when it left out the group's shared fields ([#107](https://github.com/oxleaf/cms/pull/107)).

[All changes since beta.3](https://github.com/oxleaf/cms/compare/v0.1.0-beta.3...v0.1.0-beta.4)

## 0.1.0-beta.3

This beta moves Oxleaf to Laravel Rust 0.7 and fixes ways to lose edits in the admin.

### Upgrading from 0.1.0-beta.2

- Move your app to Laravel Rust 0.7 first and follow its [upgrade guide](https://github.com/laravel/rust-framework/blob/v0.7.0/docs/upgrade.md) for 0.6.0 and 0.7.0. Then set `oxleaf = "=0.1.0-beta.3"` and use `0.1.0-beta.3` for `@oxleaf/core` and your Vue or React adapter. There are no database migrations in Oxleaf.
- Check your own models: Laravel Rust 0.6 changed a few plurals, so a model such as `Feedback` or `Medium` reads another table unless you name it.
- If your environment sets `ASSET_URL`, pages now load their Vite build from it. Upload the build there first, or remove the variable.
- Do you use `oxleaf-commerce`? Its `0.1.0-alpha.7` needs Laravel Rust 0.5. Wait for its next release and upgrade both together.

### Admin

- Edits no longer disappear or overwrite someone else's. Unsaved role assignments stay when you look at another tab of a user, text typed while a save runs stays, and saving a record that someone changed in the meantime shows the conflict ([#92](https://github.com/oxleaf/cms/pull/92), [#95](https://github.com/oxleaf/cms/pull/95)).
- While you create an item from a relation field, the picker behind it no longer takes clicks. One click there threw away what you had typed ([#95](https://github.com/oxleaf/cms/pull/95)).
- Menus and popovers in a dialog, such as the link popover of a rich text field, open above it instead of beneath it ([#95](https://github.com/oxleaf/cms/pull/95)).
- A dialog stays open while it saves. Leaving halfway could lose a new agent token, which shows only once ([#95](https://github.com/oxleaf/cms/pull/95)).
- Clearing the slug of a saved page shows an error. Before, the admin said that it was saved, while the page kept its old slug ([#88](https://github.com/oxleaf/cms/pull/88)).
- When the admin, a picker or the search for a new parent page cannot load, you see the error and "Try again" instead of an empty screen or "Nothing found." ([#89](https://github.com/oxleaf/cms/pull/89), [#91](https://github.com/oxleaf/cms/pull/91), [#92](https://github.com/oxleaf/cms/pull/92)).
- Pressing Enter while the search for a new parent page or a list filter runs no longer picks something that does not match ([#95](https://github.com/oxleaf/cms/pull/95)).
- "Save and publish" on a narrow screen closes the preview when something is wrong, so that you see what to correct ([#92](https://github.com/oxleaf/cms/pull/92)).
- Keyboard focus returns to where you were after "Discard changes?" and after a failed search ([#89](https://github.com/oxleaf/cms/pull/89), [#90](https://github.com/oxleaf/cms/pull/90), [#95](https://github.com/oxleaf/cms/pull/95)).

### Starters

- `npm create oxleaf` shows the current Oxleaf logo, and a new site has it as its favicon. An existing site can take the new [`favicon.svg`](https://github.com/oxleaf/cms/blob/main/docs/brand/favicon.svg) ([#95](https://github.com/oxleaf/cms/pull/95)).

### Framework

- Oxleaf runs on Laravel Rust 0.7.0 ([#96](https://github.com/oxleaf/cms/pull/96)).

[All changes since beta.2](https://github.com/oxleaf/cms/compare/v0.1.0-beta.2...v0.1.0-beta.3)

## 0.1.0-beta.2

This beta lets agents upload assets over MCP and gives editors a video editor in the admin, with videos in rich text.

### Upgrading from 0.1.0-beta.1

- Set `oxleaf = "=0.1.0-beta.2"` and use `0.1.0-beta.2` for `@oxleaf/core` and your Vue or React adapter. There are no database migrations.
- An agent token that may upload assets now also has the MCP tools `upload_url` and `asset_create`.

### MCP

- An agent with only a token can add an asset, such as the share image of a post: `upload_url` gives a signed URL, the agent sends the file there with one `PUT`, and `asset_create` adds it to the library. The agent needs an HTTP client of its own for the `PUT` ([#82](https://github.com/oxleaf/cms/pull/82)).

### Video

- Edit YouTube and Vimeo videos in the admin: paste a link and Oxleaf fetches the title, aspect ratio, duration when the provider gives it, and image. Set your own title, caption, start time and image ([#83](https://github.com/oxleaf/cms/pull/83)).
- Put videos in rich text with `#[field(allow(embed))]`. The Vue, React and minijinja renderers show the same player as for a video field, which contacts the provider only after a click ([#83](https://github.com/oxleaf/cms/pull/83)).
- The CLI and MCP can now set the caption and the start time of a video ([#83](https://github.com/oxleaf/cms/pull/83)).

[All changes since beta.1](https://github.com/oxleaf/cms/compare/v0.1.0-beta.1...v0.1.0-beta.2)

## 0.1.0-beta.1

The first public beta of Oxleaf. Start a site with Vue or React in one command:

```sh
npm create oxleaf@latest my-site
```

You need Rust, Node.js 22.12 or newer, npm and tar. The installer sets up the content model, the admin, the MCP server and, if you want it, demo content.

### Upgrading from 0.1.0-alpha.7

- Move your app to Laravel Rust 0.5 first and follow its [upgrade guide](https://github.com/laravel/rust-framework/blob/v0.5.0/docs/upgrade.md#v0-5-0). Then set `oxleaf = "=0.1.0-beta.1"` and use `0.1.0-beta.1` for `@oxleaf/core` and your Vue or React adapter.
- Do you use `oxleaf-commerce`? Upgrade it to [`0.1.0-alpha.7`](https://github.com/oxleaf/commerce/releases/tag/v0.1.0-alpha.7) at the same time. Older versions need Laravel Rust 0.4.
- If your site sends a `Content-Security-Policy` that limits frames and its content model has a video field, Oxleaf now adds the YouTube and Vimeo players to that policy. It sets no policy of its own.

### Video

- Show YouTube and Vimeo videos with `OxleafEmbed` in Vue and React, or with the minijinja helper. The player shows the poster and contacts the provider only after a click. A consent hook can hold that click back ([#71](https://github.com/oxleaf/cms/pull/71)).
- Fill video fields through the CLI or MCP. The admin keeps their value but cannot edit them yet; its video editor is next, together with video in rich text.

### Starters

- Choose Vue or React; both share one content model, demo content and deployment guides. Each comes with instructions for coding agents, including a list of every field type.
- Page tests in a starter site no longer answer 404 when the site runs on a port other than 8000.

### Security

- The admin's sign-in limit counts all addresses of an IPv6 `/64` network together. Before, a client could avoid the limit by changing its address within its own network.

### Framework

- Oxleaf runs on Laravel Rust 0.5.0.

[All changes since alpha.7](https://github.com/oxleaf/cms/compare/v0.1.0-alpha.7...v0.1.0-beta.1)
