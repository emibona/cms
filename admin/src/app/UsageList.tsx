// The "Used in" list of the asset detail and of the "can't be deleted" dialogs (UX 5.7, 5.18): links
// to the places that use an item, the first 20, then "and {count} more" for the rest of the list.

import { ArrowUpRight } from "lucide-react";
import { useSchema, type SchemaDescription } from "../data/schema";
import { schemaPathLabels } from "../form/validation/labels";
import { t } from "../i18n";
import { Icon } from "../ui/Icon";
import { Link } from "../ui/Link";
import { typeIcon } from "./navIcons";

/** How many places a "Used in" list links to; the rest is counted (owner decision 2026-12-11). */
export const USAGE_LIST_LIMIT = 20;

/**
 * One link of a "Used in" list: its target, its text ("{title} · {detail}", the detail on a line of
 * its own), and the place (leaf on a site) it is in.
 */
export interface UsageEntry {
  key: string;
  to: string;
  title: string;
  detail: string;
  /** The content type of the item that uses it. */
  contentType: string;
  /** The place the link is in when a place has a link per field; the key when it is left out. */
  place?: string;
}

/**
 * A usage's field path as labels joined by " › " ("Blocks › Call to action › Link"), read from its
 * schema path, so no document of the referencing leaf is needed.
 */
export function usageLabel(
  schema: SchemaDescription | null,
  contentType: string,
  schemaPath: string,
): string {
  if (schema === null) return schemaPath;
  return schemaPathLabels(schemaPath, schema, contentType).join(" › ");
}

/**
 * The list itself: the first 20 entries as links, then "and {count} more" for the places they leave
 * out. The entries are those the user may view. `total`, when given, counts every place, also
 * those the server left out of `entries` and those the user may not view: then {count} is `total`
 * minus the places the links cover. Without it, {count} is the entries beyond the first 20.
 */
export function UsageList({ entries, total }: { entries: readonly UsageEntry[]; total?: number }) {
  const schema = useSchema();
  const shown = entries.slice(0, USAGE_LIST_LIMIT);
  const more =
    total === undefined
      ? entries.length - USAGE_LIST_LIMIT
      : total - new Set(shown.map((entry) => entry.place ?? entry.key)).size;
  return (
    <>
      <ul className="flex flex-col divide-y divide-border-default border-y border-border-default">
        {shown.map((entry) => (
          <li key={entry.key}>
            <Link
              to={entry.to}
              aria-label={`${entry.title} · ${entry.detail}`}
              className="group flex items-center gap-3 py-2.5 no-underline! hover:bg-surface-subtle [&>svg]:shrink-0"
            >
              <span className="shrink-0 text-muted">
                <Icon icon={typeIcon(schema, entry.contentType)} name="reference" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-base font-medium text-text group-hover:underline">
                  {entry.title}
                </span>
                <span className="sr-only">{" · "}</span>
                <br />
                <span className="text-sm text-muted">{entry.detail}</span>
              </span>
              <Icon icon={ArrowUpRight} name="arrow-up-right" />
            </Link>
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="text-base text-muted">{t("usage.more", { count: more })}</p> : null}
    </>
  );
}
