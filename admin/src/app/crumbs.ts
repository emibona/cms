// The breadcrumbs of each screen, from its props and the schema description.

import type { ScreenState } from "./adminRouter";
import { t } from "../i18n";
import { contentTypeOf, panelOf, type SchemaDescription, type SitePlace } from "../data/schema";
import { screenErrorView } from "../data/errors";
import { plain } from "../data/resources";
import type { ResourceDescription } from "../resource/types";
import type { Crumb } from "../ui/Breadcrumbs";
import { panelUrl } from "./panelQuery";

/** The breadcrumb prop of `leaf.edit` and `leaf.create`. */
interface LeafBreadcrumb {
  panel: string | null;
  ancestors: readonly { leaf: string; title: string }[];
}

function asBreadcrumb(value: unknown): LeafBreadcrumb {
  const record = (value ?? {}) as Partial<LeafBreadcrumb>;
  return {
    panel: typeof record.panel === "string" ? record.panel : null,
    ancestors: Array.isArray(record.ancestors) ? record.ancestors : [],
  };
}

const LEAF_VIEWS = new Set(["leaf.edit", "leaf.create", "leaf.revisions"]);

/** The panel the leaf of an edit, create or history screen belongs to. */
export function leafPanel(screen: ScreenState): string | null {
  if (screen.error !== null || !LEAF_VIEWS.has(screen.view ?? "")) return null;
  return asBreadcrumb(screen.props["breadcrumb"]).panel;
}

/** The crumbs above the leaf: its panel, then the leaves between that and the leaf. */
function leafTrail(
  breadcrumb: LeafBreadcrumb,
  schema: SchemaDescription,
  place: SitePlace,
): Crumb[] {
  const site = place.site.handle;
  const panel =
    breadcrumb.panel === null ? null : panelOf(schema, place.group.handle, breadcrumb.panel);
  if (panel === null) return [{ label: t("nav.contentRoot") }];
  return [
    { label: panel.label, to: panelUrl(site, panel.handle) },
    ...breadcrumb.ancestors.map((ancestor) => ({
      label: ancestor.title === "" ? t("common.untitled") : ancestor.title,
      to: `/admin/sites/${site}/leaves/${ancestor.leaf}`,
    })),
  ];
}

const FIXED: Readonly<Record<string, Parameters<typeof t>[0]>> = {
  assets: "nav.assets",
  users: "nav.users",
  audit: "nav.audit",
  account: "nav.account",
  "account.tokens": "nav.tokens",
  redirects: "nav.redirects",
  trash: "nav.trash",
};

/** The crumbs of a folder path, one per segment, each a link to its folder in the library. */
function folderTrail(folder: string): (Crumb & { path: string })[] {
  if (folder === "") return [];
  const segments = folder.split("/");
  return segments.map((segment, index) => {
    const path = segments.slice(0, index + 1).join("/");
    return { label: segment, path, to: `/admin/assets?folder=${encodeURIComponent(path)}` };
  });
}

/** The handle of the extension resource a screen shows: `shop.variants`. */
export function resourceHandle(screen: ScreenState): string {
  return `${screen.params["namespace"] ?? ""}.${screen.params["resource"] ?? ""}`;
}

/** The crumbs of an extension's screen: its resource, then the record or the form below it. */
function extensionTrail(screen: ScreenState, description: ResourceDescription): Crumb[] {
  const handle = resourceHandle(screen);
  const resource = description.resources.find((entry) => entry.handle === handle);
  if (resource === undefined) return [];
  const label = plain(resource.label);
  if (screen.screen === "resource.index") return [{ label }];
  const index: Crumb = { label, to: `/admin${resource.paths.index}` };
  if (screen.screen === "resource.detail") {
    // The title may be a number, or a member of a member.
    const title = ["data", "record", ...(resource.title ?? "").split(".")].reduce<unknown>(
      (value, key) =>
        typeof value === "object" && value !== null
          ? (value as Record<string, unknown>)[key]
          : undefined,
      screen.props,
    );
    return [
      index,
      { label: typeof title === "string" || typeof title === "number" ? String(title) : "" },
    ];
  }
  const title = resource.create?.title ?? null;
  return [
    index,
    { label: title === null ? t("list.add", { type: plain(resource.singular) }) : plain(title) },
  ];
}

/**
 * The breadcrumbs of the current screen. Of a screen that failed to load or refuses the item only
 * the panel or the screen itself is known; what was not found or is denied has none, since its
 * place may not be told.
 */
export function crumbsFor(
  screen: ScreenState,
  schema: SchemaDescription | null,
  place: SitePlace | null,
  description: ResourceDescription,
): Crumb[] {
  if (screen.screen === null) return [];
  if (screen.error !== null) {
    const view = screenErrorView(screen.error.kind);
    if (view !== "load" && view !== "not_allowed") return [];
    const handle = screen.params["panel"];
    if (handle !== undefined) {
      const panel =
        schema === null || place === null ? null : panelOf(schema, place.group.handle, handle);
      return panel === null ? [] : [{ label: panel.label }];
    }
    const fixed = FIXED[screen.screen];
    return fixed === undefined ? [] : [{ label: t(fixed) }];
  }
  const props = screen.props;
  if (screen.view === "panel.list" || screen.view === "panel.tree") {
    if (schema === null || place === null) return [];
    const panel = panelOf(schema, place.group.handle, screen.params["panel"] ?? "");
    return panel === null ? [] : [{ label: panel.label }];
  }
  if (screen.view === "leaf.edit" || screen.view === "leaf.revisions") {
    if (schema === null || place === null) return [];
    const leaf = (props["leaf"] ?? {}) as { title?: string; leaf?: string };
    const title = leaf.title === undefined || leaf.title === "" ? t("common.untitled") : leaf.title;
    const trail = leafTrail(asBreadcrumb(props["breadcrumb"]), schema, place);
    const { panel } = asBreadcrumb(props["breadcrumb"]);
    // A single panel is its leaf: one crumb says both.
    if (panel !== null && panelOf(schema, place.group.handle, panel)?.kind === "single") {
      trail.pop();
    }
    if (screen.view === "leaf.edit") return [...trail, { label: title }];
    return [
      ...trail,
      { label: title, to: `/admin/sites/${place.site.handle}/leaves/${leaf.leaf ?? ""}` },
      { label: t("leaf.history") },
    ];
  }
  if (screen.view === "leaf.create") {
    if (schema === null || place === null) return [];
    const handle = props["content_type"];
    const type = contentTypeOf(schema, typeof handle === "string" ? handle : null);
    const trail = leafTrail(asBreadcrumb(props["breadcrumb"]), schema, place);
    const label = type === null ? "" : type.label;
    return [...trail, { label: t("leaf.create.title", { type: label }) }];
  }
  if (screen.screen === "assets") {
    const folder = screen.query["folder"] ?? "";
    if (folder === "") return [{ label: t("nav.assets") }];
    return [{ label: t("nav.assets"), to: "/admin/assets" }, ...folderTrail(folder)];
  }
  if (screen.screen === "asset.detail") {
    const asset = (props["asset"] ?? {}) as { filename?: string; folder?: string };
    const trail = folderTrail(asset.folder ?? "").map((crumb) => ({
      label: crumb.label,
      to: `/admin/assets?folder=${encodeURIComponent(crumb.path)}`,
    }));
    return [
      { label: t("nav.assets"), to: "/admin/assets" },
      ...trail,
      { label: asset.filename ?? "" },
    ];
  }
  // Roles are reached from Users, so their breadcrumbs start there (admin-ux.md 3.4).
  const users: Crumb = { label: t("nav.users"), to: "/admin/users" };
  const record = (member: string, field: string): string => {
    const data = props["data"];
    const value =
      typeof data === "object" && data !== null
        ? (data as Record<string, unknown>)[member]
        : undefined;
    const text =
      typeof value === "object" && value !== null
        ? (value as Record<string, unknown>)[field]
        : undefined;
    return typeof text === "string" ? text : "";
  };
  if (screen.screen === "user.invite") return [users, { label: t("users.invite") }];
  if (screen.screen.startsWith("resource.")) return extensionTrail(screen, description);
  if (screen.screen === "roles") return [users, { label: t("nav.roles") }];
  if (screen.screen === "role.detail") {
    return [
      users,
      { label: t("nav.roles"), to: "/admin/roles" },
      { label: record("record", "label") },
    ];
  }
  if (screen.screen === "user.detail") return [users, { label: record("record", "name") }];
  const fixed = FIXED[screen.screen];
  return fixed === undefined ? [] : [{ label: t(fixed) }];
}
