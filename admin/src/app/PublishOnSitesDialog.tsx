// "Publish {title} on sites": publish a leaf on several sites of its group in one step, also on
// sites that do not have it yet ("Enable as a copy and publish"). One row per site on which the
// user may publish the leaf, each read with `leaf_get`; one `PublishLeaf` per checked site, in group
// order, after an `EnableLeaf` as a copy where the row asks for it. A failed site does not stop the
// others; the screen reloads once, after the last site.

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { DispatchBatch } from "../data/client";
import { useData } from "../data/context";
import { siteOf, useSchema } from "../data/schema";
import { followStateOf } from "../form/follow";
import { messageArgs } from "../form/messages";
import { parseFieldPath } from "../form/paths";
import { pathLabels } from "../form/validation/labels";
import { t, tMessage, useLanguage } from "../i18n";
import { Button } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { Dialog } from "../ui/Dialog";
import { DialogActions } from "../ui/DialogActions";
import { StatusBadge } from "../ui/StatusBadge";
import { useToasts } from "../ui/Toast";
import { readFailure, type ReadFailure } from "./actions";
import { useAdminRouter } from "./adminRouter";
import type { LeafDoc } from "./leafDoc";
import { publishMenuButton } from "./LeafWorkflow";
import { ReadFailureAlert } from "./ReadFailureAlert";
import { SiteLocale } from "./SiteLocale";

/** What a row says about its site. */
export type RowKind = "ready" | "problems" | "nothing" | "notEnabled" | "absent";

/** A site's row once its `leaf_get` answered. */
export interface LoadedRow {
  site: string;
  kind: RowKind;
  status: LeafDoc["status"];
  /** The leaf's title there; empty without a document or a title. */
  title: string;
  /** The working draft's version; `null` without a document. */
  version: number | null;
  /** The publish-blocking problems, as the bulk publish dialog lists them. */
  problems: readonly string[];
  /** The number of texts that are still the followed site's text. */
  untranslated: number;
}

type Row =
  | { site: string; state: "loading" }
  | { site: string; state: "failed"; failure: ReadFailure }
  | { site: string; state: "loaded"; row: LoadedRow };

/** What a row's `leaf_get` says: its kind, in the order of UX 5.15. */
export function rowOf(site: string, doc: LeafDoc, problems: readonly string[]): LoadedRow {
  const entry = doc.localizations.find((candidate) => candidate.site === site);
  const kind: RowKind =
    entry?.state === "absent"
      ? "absent"
      : entry?.state === "disabled"
        ? "notEnabled"
        : doc.status === "published"
          ? "nothing"
          : problems.length > 0
            ? "problems"
            : "ready";
  return {
    site,
    kind,
    status: entry?.state === "absent" ? "disabled" : doc.status,
    title: entry?.state === "absent" ? "" : doc.title,
    version: doc.version,
    problems,
    untranslated: followStateOf(doc.follows)?.untranslated.length ?? 0,
  };
}

/**
 * Checked when the dialog opens: the current site when it is Draft or Changed, and every other
 * site that is Changed, each only when it is "Ready".
 */
export function checkedAtOpen(row: LoadedRow, current: string): boolean {
  if (row.kind !== "ready") return false;
  return row.status === "changed" || (row.site === current && row.status === "draft");
}

export default function PublishOnSitesDialog({
  doc,
  site,
  sites,
  title,
  dirty,
  onClose,
}: {
  doc: LeafDoc;
  /** The current site. */
  site: string;
  /** The sites of the group on which the user may publish the leaf, in group order. */
  sites: readonly string[];
  title: string;
  /** The form has unsaved changes: nothing is published until they are saved. */
  dirty: boolean;
  onClose: () => void;
}) {
  const data = useData();
  const router = useAdminRouter();
  const schema = useSchema();
  useLanguage();
  const toasts = useToasts();
  const reasonId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  // The editor keys the dialog by leaf and permitted sites. A refreshed document with
  // the same sites must not restart reads or change the editor's selection.
  const [targets] = useState(sites);
  const [rows, setRows] = useState<readonly Row[]>(() =>
    targets.map((entry) => ({ site: entry, state: "loading" as const })),
  );
  const [choices, setChoices] = useState<ReadonlyMap<string, boolean>>(new Map());
  const checked = (row: LoadedRow) =>
    (row.kind === "ready" || row.kind === "absent") &&
    (choices.get(row.site) ?? checkedAtOpen(row, site));
  const [busy, setBusy] = useState(false);
  const name = (handle: string) =>
    (schema === null ? null : siteOf(schema, handle))?.site.name ?? handle;

  const load = useCallback(
    async (target: string): Promise<Row> => {
      try {
        const read: LeafDoc = await data.read("leaf_get", { leaf: doc.leaf, site: target });
        const problems = read.problems.map((problem) => {
          const message = tMessage(problem.key, messageArgs(problem.key, problem.args, schema));
          const labels =
            schema === null
              ? []
              : pathLabels(
                  parseFieldPath(problem.path),
                  schema,
                  read.content_type,
                  read.fields ?? {},
                );
          return labels.length === 0 ? message : `${labels.join(" › ")}: ${message}`;
        });
        return { site: target, state: "loaded", row: rowOf(target, read, problems) };
      } catch (error) {
        return { site: target, state: "failed", failure: readFailure(error) };
      }
    },
    [data, doc.leaf, schema],
  );

  const show = useCallback((loaded: Row) => {
    setRows((current) => current.map((row) => (row.site === loaded.site ? loaded : row)));
  }, []);

  // The dialog is mounted when it opens: each row reads its site once, one after the other.
  useEffect(() => {
    let active = true as boolean;
    void (async () => {
      for (const target of targets) {
        const loaded = await load(target);
        if (!active) return;
        show(loaded);
      }
    })();
    return () => {
      active = false;
    };
  }, [targets, load, show]);

  const retry = (target: string) => {
    setRows((current) =>
      current.map((row) => (row.site === target ? { site: target, state: "loading" } : row)),
    );
    void load(target).then(show);
  };

  const loadedRows = rows.flatMap((row) => (row.state === "loaded" ? [row.row] : []));
  const allLoaded = loadedRows.length === rows.length;
  const selected = loadedRows.filter(checked);
  const k = selected.length;

  const publish = async () => {
    if (busy || dirty || !allLoaded || k === 0) return;
    setBusy(true);
    // The actions hold the client's reload until the last site; when none succeeded, nothing is
    // held and the screen is reloaded here, so it reloads once either way.
    const batch = new DispatchBatch();
    let succeeded = 0;
    let dispatched = false;
    for (const row of selected) {
      try {
        let version = row.version;
        if (row.kind === "absent") {
          const enabled = (await data.dispatch(
            "leaf_enable",
            { leaf: doc.leaf, site: row.site, start_from: "copy" },
            { batch },
          )) as { version?: number };
          dispatched = true;
          version = typeof enabled.version === "number" ? enabled.version : null;
        }
        await data.dispatch(
          "leaf_publish",
          { leaf: doc.leaf, site: row.site, base_version: version ?? 1 },
          { batch },
        );
        dispatched = true;
        succeeded += 1;
      } catch {
        // A failed site does not stop the others; the toast counts it.
      }
    }
    if (dispatched) await batch.end();
    else await router.reload(["leaf", "access", "revision_count", "recent_revisions"]);
    setBusy(false);
    toasts.success(
      succeeded === k
        ? t("sites.publishOn.done", { k })
        : t("sites.publishOn.partial", { k: succeeded, n: k, m: k - succeeded }),
    );
    onClose();
  };

  const stateText = (row: LoadedRow): readonly string[] => {
    if (row.kind === "ready") return [t("list.bulkPublish.ready")];
    if (row.kind === "problems") return row.problems;
    if (row.kind === "nothing") return [t("sites.publishOn.nothing")];
    if (row.kind === "notEnabled") {
      return [t("sites.publishOn.notEnabled", { site: name(row.site) })];
    }
    return [t("sites.publishOn.absent", { site: name(row.site) })];
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={t("sites.publishOn.title", { title })}
      closeButton
      initialFocus={cancelRef}
      finalFocus={publishMenuButton}
    >
      <ul
        aria-label={t("sites.title")}
        aria-busy={rows.some((row) => row.state === "loading") ? true : undefined}
        className="flex flex-col divide-y divide-border-default border-t border-border-default"
      >
        {rows.map((row) => {
          const place = schema === null ? null : siteOf(schema, row.site);
          const label = (
            <SiteLocale name={place?.site.name ?? row.site} locale={place?.site.locale ?? ""} />
          );
          if (row.state !== "loaded") {
            return (
              <li key={row.site} className="flex min-h-19 flex-col gap-1 py-4 pl-7.25">
                {label}
                {row.state === "failed" ? (
                  <ReadFailureAlert
                    failure={row.failure}
                    onRetry={() => {
                      retry(row.site);
                    }}
                  />
                ) : null}
              </li>
            );
          }
          const loaded = row.row;
          const absent = loaded.kind === "absent";
          const canCheck = loaded.kind === "ready" || absent;
          return (
            <li key={row.site} className="flex min-h-19 items-start gap-3 py-4">
              <span className="flex h-5.5 shrink-0 items-center">
                <Checkbox
                  checked={checked(loaded)}
                  disabled={!canCheck}
                  label={
                    absent
                      ? t("sites.publishOn.enableCopy")
                      : t("sites.publishOn.checkbox", { site: name(row.site) })
                  }
                  onCheckedChange={(next) => {
                    setChoices((current) => new Map(current).set(row.site, next));
                  }}
                />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0 py-px">{label}</span>
                  <StatusBadge status={loaded.status} />
                </div>
                {loaded.title === "" ? null : (
                  <span className="text-sm wrap-anywhere text-muted">{loaded.title}</span>
                )}
                {stateText(loaded).map((text) => (
                  <span
                    key={text}
                    className={
                      loaded.kind === "ready"
                        ? "flex items-center gap-2 text-sm font-medium text-success before:size-[7px] before:rounded-full before:bg-success"
                        : loaded.kind === "problems"
                          ? "text-sm text-danger"
                          : "text-sm text-muted"
                    }
                  >
                    {text}
                  </span>
                ))}
                {loaded.untranslated > 0 ? (
                  <span className="text-sm text-muted">
                    {t("sites.untranslated", { n: loaded.untranslated })}
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <DialogActions>
        {dirty ? (
          <span id={reasonId} className="text-sm text-muted">
            {t("copy.saveFirst")}
          </span>
        ) : null}
        <Button ref={cancelRef} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          variant="primary"
          busy={busy}
          disabled={dirty || !allLoaded || k === 0}
          aria-describedby={dirty ? reasonId : undefined}
          onClick={() => {
            void publish();
          }}
        >
          {t("sites.publishOn.submit", { k })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
