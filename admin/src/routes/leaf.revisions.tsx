import { ActionBar } from "../app/ActionBar";
import { clsx } from "clsx";
import {
  ArrowRight,
  Bot,
  CalendarDays,
  Image,
  LayoutList,
  Link2,
  Minus,
  Plus,
  RotateCcw,
  Tags,
  TextAlignStart,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useAdminRouter } from "../app/adminRouter";
import { AssetThumb } from "../app/AssetThumb";
import { failureHandler } from "../app/failure";
import { accessOf, holds, type LeafDoc } from "../app/leafDoc";
import { revisionEvent } from "../app/revisionEvent";
import { ScreenHeading } from "../app/ScreenHeading";
import { TimelineMark } from "../app/TimelineMark";
import type { ViewProps } from "../app/views";
import { useData } from "../data/context";
import type { ReadRevisionListOutput } from "../data/contract.gen";
import { contentTypeOf, siteOf, useSchema, type SchemaDescription } from "../data/schema";
import { useSessionStore } from "../data/session";
import type { DiffItem, FieldDiff } from "../form/compare";
import { createRefStore, type RefSeed } from "../form/refs";
import type { Fields } from "../form/types";
import { t, tEnum, useLanguage } from "../i18n";
import { formatDateTime, formatDateTimeRecent, formatNumber } from "../i18n/format";
import { RAIL, useMediaQuery } from "../lib/media";
import { actorName as nameOf } from "../state/conflict";
import { AlertDialog } from "../ui/AlertDialog";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { InlineError } from "../ui/InlineError";
import { Link } from "../ui/Link";
import { RadioGroup } from "../ui/RadioGroup";
import { Select } from "../ui/Select";
import { StatusBadge } from "../ui/StatusBadge";
import { SwitchControl } from "../ui/SwitchControl";
import { useToasts } from "../ui/Toast";

type Revision = ReadRevisionListOutput.RevisionRow;
type Compare = typeof import("../form/compare").compareDocuments;
type Part = { op: "equal" | "del" | "ins"; text: string };

/** A side of the compare view as the loader returns it: a revision, or a leaf's document. */
interface SideDoc {
  number?: number;
  variant?: "draft" | "live";
  fields?: Fields | null;
}

function sideOf(value: unknown): SideDoc | null {
  if (typeof value !== "object" || value === null) return null;
  const side: SideDoc = value;
  return side;
}

function refSeedOf(value: unknown): RefSeed {
  return typeof value === "object" && value !== null ? value : {};
}

/** The revision number a side shows in the header. */
function numberOf(side: SideDoc | null, doc: LeafDoc): number | null {
  if (side === null) return null;
  if (typeof side.number === "number") return side.number;
  if (side.variant === "live") return doc.live?.revision ?? null;
  return doc.draft?.revision ?? null;
}

/** "#{n} · {event}" (`revisionEvent`). */
function eventText(revision: Revision, schema: SchemaDescription): string {
  return t("revisions.item", { n: revision.number, event: revisionEvent(revision, schema) });
}

const DELETED = "rounded-sm bg-danger-subtle text-danger line-through";
const INSERTED = "rounded-sm bg-success-subtle text-success no-underline";

function Parts({ parts, keep }: { parts: readonly Part[]; keep: "del" | "ins" }) {
  return parts.map((part, index) => {
    const key = String(index);
    if (part.op === "equal") return <span key={key}>{part.text}</span>;
    if (part.op !== keep) return null;
    return keep === "del" ? (
      <del key={key} className={DELETED}>
        {part.text}
      </del>
    ) : (
      <ins key={key} className={INSERTED}>
        {part.text}
      </ins>
    );
  });
}

/**
 * The files or tags of one side. A tag the other side does not have is marked; so is a file among
 * several, while of a single one the two pictures say it.
 */
function Items({
  items,
  other,
  keep,
}: {
  items: readonly DiffItem[];
  other: readonly DiffItem[];
  keep: "del" | "ins";
}) {
  const Tag = keep;
  const changed = keep === "del" ? DELETED : INSERTED;
  return (
    <span className={clsx("flex", items[0]?.file ? "flex-col gap-2.5" : "flex-wrap gap-1.5")}>
      {items.map((item, index) => {
        const same = other.some((entry) => entry.key === item.key);
        const key = `${item.key}-${String(index)}`;
        if (item.file !== undefined) {
          const plain = items.length < 2 && other.length < 2;
          return (
            <span key={key} className="flex items-center gap-3">
              <AssetThumb
                url={item.file.thumbnail}
                alt=""
                kind={item.file.kind}
                className="h-13.5 w-19.5 shrink-0 rounded-sm"
              />
              <span className="min-w-0">
                {same ? (
                  item.text
                ) : (
                  <Tag className={plain ? "no-underline" : changed}>{item.text}</Tag>
                )}
              </span>
            </span>
          );
        }
        const chip =
          "inline-flex items-center gap-[5px] rounded-sm px-2 py-[3px] text-xs font-medium [&>svg]:size-[13px] [&>svg]:shrink-0";
        return same ? (
          <span key={key} className={clsx(chip, "bg-surface-sunken text-body")}>
            {item.text}
          </span>
        ) : (
          <Tag key={key} className={clsx(chip, changed)}>
            <Icon icon={keep === "del" ? Minus : Plus} name={keep === "del" ? "minus" : "plus"} />
            {item.text}
          </Tag>
        );
      })}
    </span>
  );
}

const MARKERS = {
  added: { label: "revisions.marker.added", tone: "bg-success-subtle text-success" },
  removed: { label: "revisions.marker.removed", tone: "bg-danger-subtle text-danger" },
  moved: { label: "revisions.marker.moved", tone: "bg-surface-sunken text-body" },
  changed: { label: "revisions.marker.changed", tone: "bg-surface-sunken text-body" },
} as const;

/** The icon of a field in the compare view, by its type; a type without one shows none. */
const FIELD_ICONS: Partial<Record<string, LucideIcon>> = {
  text: TextAlignStart,
  "rich-text": TextAlignStart,
  "date-time": CalendarDays,
  "multi-select": Tags,
  select: Tags,
  relation: Link2,
  link: Link2,
  asset: Image,
  blocks: LayoutList,
  list: LayoutList,
};

/** What each side of the comparison is, shown in a cell where the two stand below each other. */
interface Sides {
  from: string;
  to: string;
}

/** A row lays its cells out itself: the field above, and the two values beside or below it. */
const ROW = "grid @lg:grid-cols-2";
const CELL =
  "min-w-0 border border-border-default px-4 py-3.5 whitespace-pre-wrap wrap-anywhere text-body before:mb-1 before:block before:text-xs before:text-muted before:content-[attr(data-side)_/_''] @lg:before:hidden";
const OLD = clsx(CELL, "bg-surface-subtle @lg:border-r-0");
const NEW = clsx(CELL, "bg-surface @max-lg:border-t-0");

/** The rows of one field's diff: one row, or a heading row and one row per block or nested field. */
function DiffRows({
  diff,
  sides,
  icon,
  nested = false,
}: {
  diff: FieldDiff;
  sides: Sides;
  icon?: LucideIcon | undefined;
  nested?: boolean;
}): ReactNode {
  const heading = clsx(
    "col-span-full flex items-center gap-2 text-left font-medium text-text [&>svg]:shrink-0 [&>svg]:text-muted",
    diff.kind === "group" || diff.kind === "blocks" ? "" : "pb-2.5",
  );
  const label = (
    <>
      {icon === undefined ? null : <Icon icon={icon} name="field" />}
      {diff.label}
    </>
  );
  const row = clsx(ROW, "mt-5.5", nested ? "ml-4" : "first:mt-0");
  if (diff.kind === "text") {
    return (
      <tr className={row}>
        <th scope="row" className={heading}>
          {label}
        </th>
        <td data-side={sides.from} className={OLD}>
          <Parts parts={diff.parts} keep="del" />
        </td>
        <td data-side={sides.to} className={NEW}>
          <Parts parts={diff.parts} keep="ins" />
        </td>
      </tr>
    );
  }
  if (diff.kind === "items") {
    return (
      <tr className={row}>
        <th scope="row" className={heading}>
          {label}
        </th>
        <td data-side={sides.from} className={OLD}>
          <Items items={diff.from} other={diff.to} keep="del" />
        </td>
        <td data-side={sides.to} className={NEW}>
          <Items items={diff.to} other={diff.from} keep="ins" />
        </td>
      </tr>
    );
  }
  if (diff.kind === "value") {
    const same = diff.from === diff.to;
    return (
      <tr className={row}>
        <th scope="row" className={heading}>
          {label}
        </th>
        <td data-side={sides.from} className={OLD}>
          {same || diff.from === "" ? diff.from : <del className={DELETED}>{diff.from}</del>}
        </td>
        <td data-side={sides.to} className={NEW}>
          {same || diff.to === "" ? diff.to : <ins className={INSERTED}>{diff.to}</ins>}
        </td>
      </tr>
    );
  }
  const header = (
    <tr className={row}>
      <th scope="rowgroup" colSpan={3} className={heading}>
        {label}
      </th>
    </tr>
  );
  if (diff.kind === "group") {
    return (
      <>
        {header}
        {diff.fields.map((field) => (
          <DiffRows key={field.label} diff={field} sides={sides} nested />
        ))}
      </>
    );
  }
  return (
    <>
      {header}
      {diff.rows.map((entry, index) => {
        const marker = entry.marker === "same" ? null : MARKERS[entry.marker];
        const text = t("revisions.blockRow", { block: entry.block, summary: entry.summary });
        const old =
          entry.fromSummary === undefined
            ? text
            : t("revisions.blockRow", { block: entry.block, summary: entry.fromSummary });
        return (
          <tr
            key={`${entry.block}-${String(index)}`}
            className={clsx(ROW, "mt-2.5", nested && "ml-4")}
          >
            {/* The marker is the head of the box around the two values. */}
            <td
              className={
                marker === null
                  ? "sr-only"
                  : clsx(
                      "col-span-full border border-b-0 border-border-default px-4 py-1.5 text-xs font-medium",
                      marker.tone,
                    )
              }
            >
              {marker === null ? "" : t(marker.label)}
            </td>
            <td data-side={sides.from} className={OLD}>
              {entry.marker === "added" ? null : entry.parts === undefined ? (
                old
              ) : (
                <>
                  {`${entry.block}: `}
                  <Parts parts={entry.parts} keep="del" />
                </>
              )}
            </td>
            <td data-side={sides.to} className={NEW}>
              {entry.marker === "removed" ? null : entry.parts === undefined ? (
                text
              ) : (
                <>
                  {`${entry.block}: `}
                  <Parts parts={entry.parts} keep="ins" />
                </>
              )}
            </td>
          </tr>
        );
      })}
    </>
  );
}

/** The compare view: computed in the browser from the two documents of the screen's props. */
function CompareView({
  from,
  to,
  doc,
  schema,
  refs,
  sides,
  onlyChanged,
  only,
}: {
  from: SideDoc | null;
  to: SideDoc | null;
  doc: LeafDoc;
  schema: SchemaDescription;
  refs: RefSeed;
  sides: Sides;
  onlyChanged: boolean;
  /** There is no other revision. */
  only: boolean;
}) {
  const [compare, setCompare] = useState<{ run: Compare } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    import("../form/compare")
      .then((module) => {
        if (alive) setCompare({ run: module.compareDocuments });
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);
  if (from === null || from.fields === null || from.fields === undefined) {
    return <p className="text-base text-muted">{t(only ? "revisions.only" : "revisions.first")}</p>;
  }
  if (failed) return <InlineError>{t("error.load")}</InlineError>;
  if (compare === null || to === null) return <div aria-busy="true" />;
  const entries = compare.run(
    from.fields,
    to.fields ?? {},
    schema,
    doc.content_type,
    createRefStore(refs),
  );
  const shown = onlyChanged ? entries.filter((entry) => entry.changed) : entries;
  if (shown.length === 0) {
    return <p className="text-base text-muted">{t("revisions.noChanges")}</p>;
  }
  const fields = contentTypeOf(schema, doc.content_type)?.fields ?? [];
  return (
    <div className="@container">
      <table aria-label={t("revisions.compare")} className="block w-full text-base text-text">
        <thead className="sr-only">
          <tr>
            <th scope="col">{t("revisions.field")}</th>
            <th scope="col">{t("revisions.old")}</th>
            <th scope="col">{t("revisions.new")}</th>
          </tr>
        </thead>
        <tbody className="block">
          {shown.map((entry) => (
            <DiffRows
              key={entry.field}
              diff={entry.diff}
              sides={sides}
              icon={FIELD_ICONS[fields.find((field) => field.handle === entry.field)?.type ?? ""]}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The width from which the list and the comparison stand beside each other: Tailwind's `lg`. */
const BESIDE = "(min-width: 64rem)";

/** The parts of the screen that a narrow one shows one at a time. */
type Pane = "revisions" | "compare";

/**
 * The view `leaf.revisions`: the revisions of a leaf on a site, newest first, the compare view of
 * two of them, and "Restore revision #{n}" for users who may edit there. The two stand beside each
 * other from 1024 px; below that a switch chooses one, and choosing a revision shows its comparison.
 */
export default function View({ props }: ViewProps) {
  const schema = useSchema();
  const router = useAdminRouter();
  const screen = router.useScreen();
  const data = useData();
  const toasts = useToasts();
  const sessionStore = useSessionStore();
  useLanguage();
  const [restoring, setRestoring] = useState(false);
  const [busy, setBusy] = useState(false);
  const [onlyChanged, setOnlyChanged] = useState(true);
  const switchId = useId();
  const phone = !useMediaQuery(RAIL);
  const beside = useMediaQuery(BESIDE);
  // Below 1024 px the screen starts with its list, and a chosen revision, for which the shell mounts
  // the view again, with its comparison. The browser's Back thus returns to the list.
  const [pane, setPane] = useState<Pane>(
    screen.params["n"] === undefined && screen.query["compare"] === undefined
      ? "revisions"
      : "compare",
  );
  const cancelRef = useRef<HTMLButtonElement>(null);
  const doc = props["leaf"] as LeafDoc | undefined;
  if (doc === undefined || schema === null) {
    return <section data-view="leaf.revisions" data-loaded="no" />;
  }
  const site = screen.params["site"] ?? doc.site;
  const siteName = siteOf(schema, site)?.site.name ?? site;
  const list = (props["revisions"] ?? { items: [] }) as ReadRevisionListOutput.Root;
  const revisions = list.items;
  const from = sideOf(props["from"]);
  const to = sideOf(props["to"]);
  const fromNumber = numberOf(from, doc);
  const toNumber = numberOf(to, doc);
  const access = accessOf(props);
  const title = doc.title === "" ? t("common.untitled") : doc.title;
  const base = `/admin/sites/${site}/leaves/${doc.leaf}/revisions`;
  const selected = screen.params["n"];
  const compareQuery = screen.query["compare"];
  const target = revisions.find((revision) => revision.number === toNumber);
  const mayRestore = holds(access, site, "edit") && target !== undefined && !target.is_draft;

  const options = [
    ...revisions.map((revision) => ({
      value: String(revision.number),
      label: eventText(revision, schema),
    })),
    ...(doc.live === null
      ? []
      : [
          {
            value: "live",
            label: t("revisions.item", { n: doc.live.revision, event: t("revisions.live") }),
          },
        ]),
    {
      value: "draft",
      label:
        doc.draft === null
          ? t("revisions.draft")
          : t("revisions.item", { n: doc.draft.revision, event: t("revisions.draft") }),
    },
  ];
  const labelOf = (value: string) => options.find((option) => option.value === value)?.label ?? "";
  const fromValue =
    compareQuery ??
    (from === null
      ? ""
      : typeof from.number === "number"
        ? String(from.number)
        : from.variant === "live"
          ? "live"
          : "draft");
  const toValue = selected ?? "draft";

  const restore = async () => {
    if (target === undefined) return;
    setBusy(true);
    try {
      await data.dispatch("revision_restore", {
        leaf: doc.leaf,
        site,
        revision: target.number,
        base_version: doc.version ?? 0,
      });
    } catch (error) {
      setBusy(false);
      setRestoring(false);
      // A draft saved since the screen loaded reads the screen again, so the list shows it and
      // the restore can run again on the new version.
      failureHandler(toasts, null, data, sessionStore, () => router.reload())(error);
      return;
    }
    setBusy(false);
    setRestoring(false);
    toasts.success(t("revisions.restored", { n: target.number }));
    await router.navigate(`/admin/sites/${site}/leaves/${doc.leaf}`);
  };

  return (
    <section data-view="leaf.revisions" data-loaded="yes" className="flex flex-col">
      <ActionBar>
        <div className="flex min-w-0 flex-1 flex-col gap-1 wrap-anywhere">
          <ScreenHeading title={t("revisions.title", { title })}>
            {phone ? t("leaf.history") : undefined}
          </ScreenHeading>
          {phone ? <p className="truncate text-base text-muted">{title}</p> : null}
        </div>
        <div className="shrink-0 lg:hidden">
          <RadioGroup
            label={t("revisions.view")}
            variant="segmented"
            value={pane}
            onValueChange={setPane}
            options={[
              { value: "revisions", label: t("revisions.list") },
              { value: "compare", label: t("revisions.compare") },
            ]}
          />
        </div>
      </ActionBar>
      <div className="-mx-gutter -mb-gutter flex lg:min-h-[calc(100dvh-var(--spacing-header)-var(--spacing-bar))]">
        <div
          className={clsx(
            "w-full shrink-0 px-4 pt-4 pb-6 max-md:px-3.5 max-md:pt-2 lg:w-79 lg:border-r lg:border-border-default lg:bg-surface-subtle",
            pane !== "revisions" && "max-lg:hidden",
          )}
        >
          <h2 className="mb-4 flex items-center gap-2.5 px-2 text-md font-semibold text-text max-md:mb-2">
            {t("revisions.list")}
            <span
              aria-hidden="true"
              className="rounded-sm bg-surface-sunken px-2 py-[3px] text-xs font-medium text-body"
            >
              {formatNumber(revisions.length)}
            </span>
          </h2>
          <ol aria-label={t("revisions.list")} className="flex flex-col">
            {revisions.map((revision, index) => {
              const current = revision.number === toNumber;
              return (
                <li
                  key={revision.id}
                  className={clsx(
                    "relative flex items-start gap-[13px] rounded-sm px-3 py-2.5",
                    current ? "bg-accent-subtle" : "hover:bg-surface-sunken",
                  )}
                >
                  <TimelineMark
                    tone={current ? "accent" : revision.is_live ? "live" : "none"}
                    last={index === revisions.length - 1}
                    reach="-bottom-5"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
                    <div className="flex items-start justify-between gap-2">
                      {/* The link covers the whole item. */}
                      <Link
                        to={`${base}/${String(revision.number)}`}
                        aria-current={current ? "true" : undefined}
                        className="min-w-0 text-base font-medium wrap-anywhere text-text! after:absolute after:inset-0 hover:no-underline"
                      >
                        <span className="mr-[7px] text-sm font-normal text-muted">
                          #{revision.number}
                        </span>
                        <span className="sr-only"> · </span>
                        {revisionEvent(revision, schema)}
                      </Link>
                      <span className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                        {revision.is_live ? (
                          <span className="flex items-center gap-1.5 text-sm font-medium text-success">
                            <span aria-hidden="true" className="size-2 rounded-full bg-success" />
                            <span>{t("revisions.live")}</span>
                          </span>
                        ) : null}
                        {revision.is_scheduled ? <StatusBadge status="scheduled" /> : null}
                        {revision.is_draft ? <StatusBadge status="draft" /> : null}
                      </span>
                    </div>
                    <span className="flex items-start gap-1.5 text-sm wrap-anywhere text-body [&>svg]:mt-px [&>svg]:shrink-0 [&>svg]:text-muted">
                      {revision.actor.kind === "token" ? <Icon icon={Bot} name="bot" /> : null}
                      {nameOf(revision.actor)}
                    </span>
                    <span className="flex justify-between gap-2 text-xs">
                      <span title={formatDateTime(revision.at)} className="text-muted">
                        {formatDateTimeRecent(revision.at, { standalone: true })}
                      </span>
                      <span className="text-body">{tEnum("source", revision.source)}</span>
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
        <div
          className={clsx(
            "min-w-0 flex-1 px-gutter pt-7 pb-8 max-md:pt-4.5",
            pane !== "compare" && "max-lg:hidden",
          )}
        >
          <div className="mb-4.5 flex flex-wrap items-center justify-between gap-3">
            {fromNumber === null || toNumber === null ? null : (
              <h2 className="text-dialog font-semibold text-text">
                {t("revisions.comparing", { from: fromNumber, to: toNumber })}
              </h2>
            )}
            {mayRestore ? (
              <Button
                onClick={() => {
                  setRestoring(true);
                }}
              >
                <Icon icon={RotateCcw} name="rotate-ccw" />
                {t("revisions.restore", { n: target.number })}
              </Button>
            ) : null}
          </div>
          <div className="mb-5.5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-border-default pb-5.5">
            <div className="grid w-full max-w-md grid-cols-[1fr_auto_1fr] items-end gap-3 max-md:max-w-none max-md:gap-2.5">
              <Select
                label={t("revisions.from")}
                compact
                value={fromValue}
                options={options}
                onValueChange={(value) => {
                  const path = selected === undefined ? base : `${base}/${selected}`;
                  void router.navigate(`${path}?compare=${value}`, { replace: true });
                }}
              />
              <span className="flex h-control items-center text-muted">
                <Icon icon={ArrowRight} name="arrow-right" />
              </span>
              <Select
                label={t("revisions.to")}
                compact
                value={toValue}
                options={options}
                onValueChange={(value) => {
                  const number = value === "live" ? doc.live?.revision : Number(value);
                  const path =
                    value === "draft" || number === undefined || Number.isNaN(number)
                      ? base
                      : `${base}/${String(number)}`;
                  // The draft has the URL of the list, which a narrow screen shows without a side
                  // to compare with: there the URL names the draft's own default.
                  const previous = doc.live === null ? revisions[1]?.number : "live";
                  const compare = compareQuery ?? (path === base && !beside ? previous : undefined);
                  void router.navigate(
                    compare === undefined ? path : `${path}?compare=${String(compare)}`,
                  );
                }}
              />
            </div>
            <div className="flex min-h-control items-center gap-[9px]">
              <SwitchControl id={switchId} checked={onlyChanged} onCheckedChange={setOnlyChanged} />
              <label htmlFor={switchId} className="text-sm text-body">
                {t("revisions.onlyChanged")}
              </label>
            </div>
          </div>
          <CompareView
            from={from}
            to={to}
            doc={doc}
            schema={schema}
            refs={refSeedOf(props["refs"])}
            sides={{ from: labelOf(fromValue), to: labelOf(toValue) }}
            onlyChanged={onlyChanged}
            only={revisions.length === 1}
          />
        </div>
      </div>
      {mayRestore ? (
        <AlertDialog
          open={restoring}
          onOpenChange={(open) => {
            if (!open && !busy) setRestoring(false);
          }}
          title={t("revisions.restoreTitle", { n: target.number })}
          description={t("revisions.restoreText", { site: siteName, n: target.number })}
          closeButton
          initialFocus={cancelRef}
        >
          <Button
            ref={cancelRef}
            onClick={() => {
              setRestoring(false);
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            onClick={() => {
              void restore();
            }}
          >
            {t("revisions.restoreConfirm")}
          </Button>
        </AlertDialog>
      ) : null}
    </section>
  );
}
