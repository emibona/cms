import { clsx } from "clsx";
import type { ReactNode } from "react";
import { contentTypeOf, siteOf, type SchemaDescription } from "../../data/schema";
import { t, useLanguage } from "../../i18n";
import { StatusBadge, type Status } from "../../ui/StatusBadge";
import type { LeafSummary } from "../refs";

const STATUSES: readonly string[] = ["draft", "published", "changed", "scheduled", "disabled"];

/** The status of a leaf summary or of a picker's row, when it names one. */
export function statusOf(summary: { readonly status?: unknown } | null | undefined): Status | null {
  const status = summary?.status;
  return typeof status === "string" && STATUSES.includes(status) ? (status as Status) : null;
}

/** The title of a referenced leaf: "Missing item" for one that no longer exists (`null`). */
export function leafTitle(id: string, summary: LeafSummary | null | undefined): string {
  if (summary === null) return t("relation.missing");
  if (typeof summary?.title !== "string") return id;
  return summary.title === "" ? t("common.untitled") : summary.title;
}

/**
 * What stands below the title of a referenced leaf: its content type and path, or the warning "Not
 * enabled on {site}" when it is disabled on the form's site. `null` when there is nothing to say.
 */
export function useLeafMeta({
  summary,
  schema,
  site,
  showType,
}: {
  summary: LeafSummary | null | undefined;
  schema: SchemaDescription;
  site: string;
  showType: boolean;
}): ReactNode {
  useLanguage();
  if (statusOf(summary) === "disabled") {
    const name = siteOf(schema, site)?.site.name ?? site;
    return <span className="text-warning">{t("relation.notEnabled", { site: name })}</span>;
  }
  const type = showType ? contentTypeOf(schema, summary?.content_type) : null;
  const path = typeof summary?.path === "string" ? summary.path : null;
  if (type === null && path === null) return null;
  return (
    <>
      {type === null ? null : <span>{type.label}</span>}
      {type === null || path === null ? null : " "}
      {path === null ? null : <span>{path}</span>}
    </>
  );
}

/**
 * The text of a row about a referenced leaf or an asset: a title above a line of details, and the
 * status at the end. On a phone the status stands on the second line, so the title keeps its room.
 */
export function RowText({
  title,
  meta,
  status = null,
}: {
  title: string;
  meta: ReactNode;
  status?: Status | null;
}) {
  return (
    <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 max-md:grid-cols-[auto_minmax(0,1fr)] max-md:gap-x-2">
      <span
        data-row-title=""
        title={title}
        className="truncate text-base font-medium text-text max-md:col-span-2"
      >
        {title}
      </span>
      {status === null ? null : (
        <span className="row-span-2 max-md:col-start-1 max-md:row-span-1 max-md:row-start-2">
          <StatusBadge status={status} />
        </span>
      )}
      {meta === null ? null : (
        <span
          className={clsx(
            "col-start-1 row-start-2 truncate text-sm text-muted",
            status === null ? "max-md:col-span-2" : "max-md:col-start-2",
          )}
        >
          {meta}
        </span>
      )}
    </div>
  );
}

/** A referenced leaf in a row, with its content type, path and status. */
export function LeafRow({
  id,
  summary,
  schema,
  site,
}: {
  id: string;
  summary: LeafSummary | null | undefined;
  schema: SchemaDescription;
  site: string;
}) {
  const meta = useLeafMeta({ summary, schema, site, showType: true });
  return <RowText title={leafTitle(id, summary)} meta={meta} status={statusOf(summary)} />;
}

/** The path and the status of the one leaf a box holds, on a line below it. */
export function LeafDetails(props: {
  summary: LeafSummary | null | undefined;
  schema: SchemaDescription;
  site: string;
  showType: boolean;
}) {
  const meta = useLeafMeta(props);
  const status = statusOf(props.summary);
  if (meta === null && status === null) return null;
  return (
    <div className="flex min-w-0 items-center gap-2 text-sm text-muted">
      {status === null ? null : <StatusBadge status={status} />}
      {meta === null ? null : <span className="min-w-0 truncate">{meta}</span>}
    </div>
  );
}
