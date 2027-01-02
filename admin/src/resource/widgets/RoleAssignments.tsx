// `role_assignments`: the role assignments of a user. The editor offers only the roles, scopes and
// panels the signed-in user holds (an administrator, who holds every core capability, is offered
// every role); the server checks every assignment again.

import { ChevronDown, Plus, X } from "lucide-react";
import { useId } from "react";
import type { PanelDescription, SchemaDescription } from "../../data/schema";
import { useSchema } from "../../data/schema";
import { useSession, type SessionData } from "../../data/session";
import { t } from "../../i18n";
import { Button } from "../../ui/Button";
import { FIELD } from "../../ui/field";
import { Checkbox } from "../../ui/Checkbox";
import { Fieldset } from "../../ui/Fieldset";
import { Icon } from "../../ui/Icon";
import { InlineError } from "../../ui/InlineError";
import { groupName, siteName } from "../texts";

/** One assignment: a role, a scope and the panels it is limited to. */
export interface Assignment {
  role: string;
  scope: { site_group: string } | { site: string };
  panels: "all" | readonly string[];
}

/** A role of `role_list`. */
export interface RoleOption {
  handle: string;
  label: string;
}

/** The core install-wide capabilities: a user who holds every one sees every role. */
const CORE_CAPABILITIES = [
  "assets.view",
  "assets.upload",
  "assets.edit",
  "assets.delete",
  "users.manage",
  "audit.view",
  "tokens.manage_all",
  "trash.empty",
];

/** A role handle as a label, when `role_list` did not give one: "translator" → "Translator". */
function humanizeHandle(handle: string): string {
  const text = handle.replace(/[-_]+/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The assignments of a value; malformed entries are left out. */
export function assignmentsOf(value: unknown): Assignment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    const scope = item["scope"] as Record<string, unknown> | null | undefined;
    if (typeof item["role"] !== "string" || typeof scope !== "object" || scope === null) return [];
    const panels = item["panels"];
    const assignment: Assignment = {
      role: item["role"],
      scope:
        typeof scope["site"] === "string"
          ? { site: scope["site"] }
          : { site_group: typeof scope["site_group"] === "string" ? scope["site_group"] : "" },
      panels: Array.isArray(panels)
        ? panels.filter((panel): panel is string => typeof panel === "string")
        : "all",
    };
    return [assignment];
  });
}

/** The roles of a `role_list` output. */
export function rolesOf(output: unknown): RoleOption[] {
  const items = (output as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item: unknown) => {
    const role = item as { handle?: unknown; label?: unknown } | null;
    return role !== null && typeof role.handle === "string"
      ? [{ handle: role.handle, label: typeof role.label === "string" ? role.label : role.handle }]
      : [];
  });
}

function groupOfScope(schema: SchemaDescription | null, scope: Assignment["scope"]): string {
  if ("site_group" in scope) return scope.site_group;
  for (const group of schema?.site_groups ?? []) {
    if (group.sites.some((site) => site.handle === scope.site)) return group.handle;
  }
  return "";
}

function panelsOfGroup(schema: SchemaDescription | null, group: string): PanelDescription[] {
  const entry = schema?.schema.panels?.find((candidate) => candidate.site_group === group);
  return entry?.sections.flatMap((section) => section.panels) ?? [];
}

function panelName(schema: SchemaDescription | null, group: string, handle: string): string {
  const panel = panelsOfGroup(schema, group).find((candidate) => candidate.handle === handle);
  return panel === undefined ? handle : panel.label;
}

function scopeText(schema: SchemaDescription | null, scope: Assignment["scope"]): string {
  const group = groupName(schema, groupOfScope(schema, scope));
  return "site" in scope
    ? t("widget.scopes.site", { group, site: siteName(schema, scope.site) })
    : group;
}

/** The scope of an assignment, and the panels it is limited to. */
function partsOf(assignment: Assignment, schema: SchemaDescription | null): string[] {
  const parts = [scopeText(schema, assignment.scope)];
  if (assignment.panels !== "all") {
    const group = groupOfScope(schema, assignment.scope);
    parts.push(
      t("widget.roles.panelsLine", {
        panels: assignment.panels.map((panel) => panelName(schema, group, panel)).join(", "),
      }),
    );
  }
  return parts;
}

/** "Editor · Oxleaf Demo · Panels: News": one line per assignment. */
export function assignmentLines(
  value: unknown,
  schema: SchemaDescription | null,
  roles: readonly RoleOption[],
): string[] {
  return assignmentsOf(value).map((assignment) => {
    const role =
      roles.find((candidate) => candidate.handle === assignment.role)?.label ??
      humanizeHandle(assignment.role);
    return [role, ...partsOf(assignment, schema)].join(" · ");
  });
}

/** A scope alone, as a role lists its holders: "Oxleaf Demo · Panels: News". */
function scopeLine(value: unknown, row: unknown, schema: SchemaDescription | null): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const panels = typeof row === "object" && row !== null && "panels" in row ? row.panels : "all";
  const [assignment] = assignmentsOf([{ role: "", scope: value, panels }]);
  return assignment === undefined ? null : partsOf(assignment, schema).join(" · ");
}

/**
 * The read-only summary: one line per assignment, or, for the scope of a role's holder, that scope
 * with the panels of its row.
 */
export function RoleAssignmentsSummary({
  value,
  roles = [],
  row,
}: {
  value: unknown;
  roles?: readonly RoleOption[];
  row?: unknown;
}) {
  const schema = useSchema();
  const scope = scopeLine(value, row, schema);
  if (scope !== null) return <span>{scope}</span>;
  const lines = assignmentLines(value, schema, roles);
  return (
    <span className="flex flex-col gap-0.5">
      {lines.map((line, index) => (
        <span key={index}>{line}</span>
      ))}
    </span>
  );
}

/** The scopes the signed-in user holds: a whole group when they access each of its sites. */
function scopeOptions(
  session: SessionData | null,
  schema: SchemaDescription | null,
): { value: string; label: string; scope: Assignment["scope"] }[] {
  const accessible = new Set(session?.access.sites.map((entry) => entry.site) ?? []);
  const out: { value: string; label: string; scope: Assignment["scope"] }[] = [];
  for (const group of schema?.site_groups ?? []) {
    const sites = group.sites.filter((site) => accessible.has(site.handle));
    if (sites.length === 0) continue;
    if (sites.length === group.sites.length) {
      out.push({
        value: `group:${group.handle}`,
        label: t("widget.roles.group", { group: group.name }),
        scope: { site_group: group.handle },
      });
    }
    for (const site of sites) {
      out.push({
        value: `site:${site.handle}`,
        label: t("widget.scopes.site", { group: group.name, site: site.name }),
        scope: { site: site.handle },
      });
    }
  }
  return out;
}

function scopeValue(scope: Assignment["scope"]): string {
  return "site" in scope ? `site:${scope.site}` : `group:${scope.site_group}`;
}

/** The panels the signed-in user is limited to on a scope, or `null` when every panel is theirs. */
function limitedPanels(
  session: SessionData | null,
  schema: SchemaDescription | null,
  scope: Assignment["scope"],
): readonly string[] | null {
  const group = groupOfScope(schema, scope);
  const all = panelsOfGroup(schema, group).map((panel) => panel.handle);
  const sites =
    session?.access.sites.filter((entry) =>
      "site" in scope ? entry.site === scope.site : entry.site_group === scope.site_group,
    ) ?? [];
  const held = new Set(sites.flatMap((entry) => entry.panels.map((panel) => panel.panel)));
  return all.every((panel) => held.has(panel)) ? null : all.filter((panel) => held.has(panel));
}

/** The roles the signed-in user may offer. */
export function offeredRoles(
  session: SessionData | null,
  roles: readonly RoleOption[],
): RoleOption[] {
  const capabilities = session?.access.capabilities ?? [];
  if (CORE_CAPABILITIES.every((capability) => capabilities.includes(capability))) return [...roles];
  const held = (session?.user as { roles?: readonly string[] } | undefined)?.roles ?? [];
  return roles.filter((role) => held.includes(role.handle));
}

/** A new row: the first role and scope offered, with every panel the user holds there. */
export function emptyRow(
  session: SessionData | null,
  schema: SchemaDescription | null,
  roles: readonly RoleOption[],
): Assignment {
  const scope = scopeOptions(session, schema)[0]?.scope ?? { site_group: "" };
  return {
    role: offeredRoles(session, roles)[0]?.handle ?? "",
    scope,
    panels: limitedPanels(session, schema, scope) ?? "all",
  };
}

/** The problem of a value, once the form was submitted: no row, or a row without a panel. */
export function assignmentsProblem(value: unknown, required: boolean): string | null {
  const rows = assignmentsOf(value);
  if (required && rows.length === 0) return t("users.rolesRequired");
  if (rows.some((row) => row.panels !== "all" && row.panels.length === 0)) {
    return t("users.choosePanel");
  }
  return null;
}

/** A select of the platform: a phone opens its own list of roles. */
function Choice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-[7px]">
      <label htmlFor={id} className="text-base font-medium text-text">
        {label}
      </label>
      <span className="relative flex items-center">
        <select
          id={id}
          className={`${FIELD} h-field w-full appearance-none truncate pr-9`}
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute right-3 text-muted">
          <Icon icon={ChevronDown} name="chevron-down" />
        </span>
      </span>
    </div>
  );
}

/** The editor of role assignments. */
export function RoleAssignmentsEditor({
  label,
  hideLabel = false,
  value,
  onChange,
  roles,
  error,
}: {
  label: string;
  /** The heading above says the same. */
  hideLabel?: boolean;
  value: unknown;
  onChange: (value: Assignment[]) => void;
  roles: readonly RoleOption[];
  error: string | null;
}) {
  const session = useSession();
  const schema = useSchema();
  const rows = assignmentsOf(value);
  const offered = offeredRoles(session, roles);
  const scopes = scopeOptions(session, schema);
  const replace = (index: number, row: Assignment) => {
    onChange(rows.map((current, at) => (at === index ? row : current)));
  };
  return (
    <Fieldset legend={label} hideLegend={hideLabel}>
      {rows.map((row, index) => {
        const group = groupOfScope(schema, row.scope);
        const limited = limitedPanels(session, schema, row.scope);
        const panels = panelsOfGroup(schema, group).filter(
          (panel) => limited === null || limited.includes(panel.handle),
        );
        // A select with no matching option would display its first option as the saved value.
        const canEdit =
          offered.some((role) => role.handle === row.role) &&
          scopes.some((option) => option.value === scopeValue(row.scope)) &&
          (row.panels === "all"
            ? limited === null
            : row.panels.every((handle) => panels.some((panel) => panel.handle === handle)));
        if (!canEdit) {
          return (
            <div key={index} className={`${CARD} text-base text-body`}>
              <RoleAssignmentsSummary value={[row]} roles={roles} />
            </div>
          );
        }
        const name = offered.find((role) => role.handle === row.role)?.label ?? row.role;
        return (
          <div key={index} className={`${CARD} flex flex-col gap-4`}>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-text">{name}</h3>
              <Button
                variant="ghost"
                size="sm"
                className="-my-1.5 -mr-2"
                onClick={() => {
                  onChange(rows.filter((_, at) => at !== index));
                }}
              >
                <Icon icon={X} name="x" />
                {t("assignments.remove")}
              </Button>
            </div>
            <div className="flex gap-3.5 max-md:flex-col max-md:gap-4">
              <Choice
                label={t("roles.singular")}
                value={row.role}
                options={offered.map((role) => ({ value: role.handle, label: role.label }))}
                onChange={(role) => {
                  replace(index, { ...row, role });
                }}
              />
              <Choice
                label={t("roles.col.scope")}
                value={scopeValue(row.scope)}
                options={scopes}
                onChange={(chosen) => {
                  const scope = scopes.find((option) => option.value === chosen);
                  if (scope === undefined) return;
                  replace(index, {
                    ...row,
                    scope: scope.scope,
                    panels: limitedPanels(session, schema, scope.scope) ?? "all",
                  });
                }}
              />
            </div>
            <Fieldset legend={t("widget.roles.panels")}>
              <Checkbox
                checked={row.panels === "all"}
                disabled={limited !== null}
                onCheckedChange={(checked) => {
                  replace(index, { ...row, panels: checked ? "all" : [] });
                }}
              >
                {t("users.allPanels")}
              </Checkbox>
              {row.panels === "all" ? null : (
                <div className="flex flex-wrap gap-x-5 gap-y-3 border-t border-border-default pt-3.5 max-md:gap-y-4">
                  {panels.map((panel) => {
                    const chosen = row.panels !== "all" && row.panels.includes(panel.handle);
                    return (
                      <Checkbox
                        key={panel.handle}
                        checked={chosen}
                        onCheckedChange={(checked) => {
                          const current = row.panels === "all" ? [] : row.panels;
                          const next = panels
                            .map((candidate) => candidate.handle)
                            .filter((handle) =>
                              handle === panel.handle ? checked : current.includes(handle),
                            );
                          replace(index, { ...row, panels: next });
                        }}
                      >
                        {panel.label}
                      </Checkbox>
                    );
                  })}
                </div>
              )}
            </Fieldset>
          </div>
        );
      })}
      <div className={rows.length === 0 ? undefined : "mt-1"}>
        <Button
          onClick={() => {
            onChange([...rows, emptyRow(session, schema, roles)]);
          }}
        >
          <Icon icon={Plus} name="plus" />
          {t("widget.roles.add")}
        </Button>
      </div>
      {error === null ? null : <InlineError>{error}</InlineError>}
    </Fieldset>
  );
}

/** One assignment: a card, 20 px inside its outline. */
const CARD = "border border-border-raised bg-surface-subtle p-5 max-md:p-4";
