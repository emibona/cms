// `audit_entry`: one audit entry in a slide-over, read with `audit_get` when it opens. It shows the
// entry's fields, the changed fields of a content change with the link to the revision compare
// view, or, for an extension's code, the members of `details`. It has no edit or delete control.

import { ArrowRight, ArrowUpRight, Bot, PencilLine, Settings } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { readFailure } from "../../app/actions";
import { ReadFailureAlert } from "../../app/ReadFailureAlert";
import { useData } from "../../data/context";
import { useSchema, type SchemaDescription } from "../../data/schema";
import { t, tEnum } from "../../i18n";
import { formatDateTime } from "../../i18n/format";
import { Avatar } from "../../ui/Avatar";
import { Badge } from "../../ui/Badge";
import { Dialog } from "../../ui/Dialog";
import { Icon } from "../../ui/Icon";
import { Link } from "../../ui/Link";
import { Skeleton } from "../../ui/Skeleton";
import { useDescription, useTimeZone } from "../context";
import { str } from "../refs";
import { targetPath } from "../target";
import { actorText, labelText, siteName } from "../texts";

type Entry = Readonly<Record<string, unknown>>;

function text(value: unknown): string {
  return str(value);
}

/** A key of `details` as a label: `previous_price` → "Previous price". */
export function humanize(key: string): string {
  const words = key.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A value of `details` as text: a scalar as it is, anything else as compact JSON. */
export function detailText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

/** The label of a changed field: the first field with that handle in the schema description. */
function fieldLabel(schema: SchemaDescription | null, handle: string): string {
  for (const type of schema?.schema.content_types ?? []) {
    const field = type.fields.find((candidate) => candidate.handle === handle);
    if (field !== undefined) return field.label;
  }
  return humanize(handle);
}

/** Whether an audit code is one of Oxleaf's own. */
function isCoreCode(code: string): boolean {
  return !code.includes(".");
}

/** The slide-over of one audit entry. */
export function AuditEntryPanel({
  seq,
  open,
  onOpenChange,
}: {
  seq: unknown;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const data = useData();
  const schema = useSchema();
  const description = useDescription();
  const zone = useTimeZone();
  const [loaded, setLoaded] = useState<{
    seq: unknown;
    entry: Entry | null;
    failure: unknown;
  } | null>(null);
  // An answer for another entry is told apart by its `seq`.
  const load = useCallback(() => {
    data.readByName("audit_get", { seq }).then(
      (output) => {
        setLoaded({ seq, entry: output as Entry, failure: null });
      },
      (error: unknown) => {
        setLoaded({ seq, entry: null, failure: error ?? new Error("read failed") });
      },
    );
  }, [data, seq]);
  useEffect(() => {
    if (open) load();
  }, [open, load]);
  const current = loaded !== null && loaded.seq === seq ? loaded : null;
  const entry = current?.entry ?? null;
  const failure = current?.failure ?? null;

  const code = text(entry?.["code"]);
  const details = (entry?.["details"] ?? {}) as Record<string, unknown>;
  const target = (entry?.["target"] ?? {}) as Record<string, unknown>;
  const site = text(entry?.["site"]);
  const changed = Array.isArray(details["changed_fields"])
    ? (details["changed_fields"] as unknown[]).filter(
        (field): field is string => typeof field === "string",
      )
    : [];
  const revision = details["revision"];
  const previous = details["previous_revision"];
  const compare =
    isCoreCode(code) &&
    (typeof revision === "number" || typeof revision === "string") &&
    (typeof previous === "number" || typeof previous === "string") &&
    site !== ""
      ? `/admin/sites/${site}/leaves/${text(target["id"])}/revisions/${String(revision)}?compare=${String(previous)}`
      : null;
  const actor = actorText(entry?.["actor"], description);
  const label = text(target["label"]);
  const path = targetPath(target, site === "" ? null : site, description.resources);
  const count = details["count"];
  const rows: [string, string][] = [
    [
      t("audit.col.time"),
      typeof entry?.["at"] === "string" ? formatDateTime(entry["at"], zone) : "",
    ],
    [t("audit.col.action"), labelText("audit_code", code, description, schema)],
    [t("audit.col.site"), site === "" ? t("common.dash") : siteName(schema, site)],
  ];
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("audit.singular")}
      variant="sheet"
      closeButton
    >
      {failure !== null ? (
        <ReadFailureAlert
          failure={readFailure(failure)}
          onRetry={() => {
            setLoaded(null);
            load();
          }}
        />
      ) : entry === null ? (
        <div aria-busy="true" className="flex flex-col gap-5">
          <Skeleton className="h-11" />
          <Skeleton className="h-24" />
        </div>
      ) : (
        <>
          <div className="flex items-center gap-3 border-b border-border-default pb-5">
            {actor.agent || !hasPerson(entry["actor"]) ? (
              <span className="inline-flex size-11 shrink-0 items-center justify-center bg-surface-sunken text-body">
                <Icon icon={actor.agent ? Bot : Settings} name="agent" size={20} />
              </span>
            ) : (
              <Avatar name={actor.name} current={false} />
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 wrap-anywhere">
              <p className="text-base font-medium text-text">{actor.name}</p>
              {actor.owner === null ? null : (
                <p className="text-sm text-muted">{t("audit.ownedBy", { owner: actor.owner })}</p>
              )}
            </div>
            <Badge>{tEnum("source", text(entry["source"]))}</Badge>
          </div>
          <dl className="flex flex-col gap-5 pt-5">
            {rows.map(([term, value]) => (
              <Pair key={term} term={term} value={value} />
            ))}
            <div className="flex flex-col gap-1.5">
              <dt className="text-base font-medium text-text">{t("audit.col.item")}</dt>
              <dd className="text-base wrap-anywhere text-body">
                {path === null ? (
                  label === "" && typeof count === "number" ? (
                    t("trash.emptiedItem", { n: count })
                  ) : (
                    label
                  )
                ) : (
                  <Link to={path} className="inline-flex items-center gap-1.5 font-medium">
                    {label}
                    <Icon icon={ArrowUpRight} name="arrow-up-right" />
                  </Link>
                )}
              </dd>
            </div>
            {isCoreCode(code)
              ? null
              : Object.entries(details).map(([key, value]) => (
                  <Pair key={key} term={humanize(key)} value={detailText(value)} />
                ))}
          </dl>
          {isCoreCode(code) && changed.length > 0 ? (
            <section className="mt-5 border-t border-border-default pt-5">
              <h3 className="pb-2 text-md font-semibold text-text">
                {t("resource.changedFields")}
              </h3>
              <ul>
                {changed.map((field) => (
                  <li
                    key={field}
                    className="flex min-h-[41px] items-center gap-2.5 border-b border-border-default text-base text-text [&>svg]:text-muted"
                  >
                    <Icon icon={PencilLine} name="pencil-line" />
                    {fieldLabel(schema, field)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {compare === null ? null : (
            <p className="mt-5">
              <Link to={compare} className="inline-flex items-center gap-1.5 text-sm font-medium">
                {t("resource.compare")}
                <Icon icon={ArrowRight} name="arrow-right" />
              </Link>
            </p>
          )}
        </>
      )}
    </Dialog>
  );
}

/** Whether the actor is a person or a person's token, not the system or an extension. */
function hasPerson(actor: unknown): boolean {
  const kind = typeof actor === "object" && actor !== null && "kind" in actor ? actor.kind : null;
  return kind === "user" || kind === "token";
}

/** A term and its value at the two ends of a line. */
function Pair({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-6">
      <dt className="shrink-0 text-sm text-muted">{term}</dt>
      <dd className="min-w-0 text-right text-base wrap-anywhere text-body">{value}</dd>
    </div>
  );
}
