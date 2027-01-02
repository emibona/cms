// The dialogs of a list panel's bulk actions: publish, unpublish and move to the trash, one
// action per item in row order.

import { ArrowUpRight, CircleAlert, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useData } from "../data/context";
import { AdminError } from "../data/errors";
import { messageArgs } from "../form/messages";
import { runBulk } from "../data/bulk";
import { contentTypeOf, useSchema } from "../data/schema";
import { useSessionStore } from "../data/session";
import { t, tMessage, useLanguage } from "../i18n";
import { AlertDialog } from "../ui/AlertDialog";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { DialogActions } from "../ui/DialogActions";
import { Icon } from "../ui/Icon";
import { Link } from "../ui/Link";
import { useToasts } from "../ui/Toast";
import { afterReadFailure, readFailure, type ReadFailure } from "./actions";
import { useAdminRouter } from "./adminRouter";
import { ReadFailureAlert } from "./ReadFailureAlert";

/** A selected row of the list. */
export interface BulkRow {
  leaf: string;
  title: string;
  content_type: string;
}

function titleOf(row: BulkRow): string {
  return row.title === "" ? t("common.untitled") : row.title;
}

/** The rows of a dialog's items, between rules. */
const ITEMS = "flex flex-col divide-y divide-border-default border-t border-border-default";

interface PublishEntry {
  row: BulkRow;
  version: number | null;
  problems: readonly string[];
}

/** "Publish {n} items on {site}?": each item with "Ready" or the problems that block it. */
export function BulkPublishDialog({
  open,
  onClose,
  rows,
  site,
  siteName,
}: {
  open: boolean;
  onClose: () => void;
  rows: readonly BulkRow[];
  site: string;
  siteName: string;
}) {
  const data = useData();
  const schema = useSchema();
  useLanguage();
  const toasts = useToasts();
  const [entries, setEntries] = useState<readonly PublishEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // The dialog is mounted when it opens, so its state starts empty.
  useEffect(() => {
    if (!open) return undefined;
    // `as boolean`: the cleanup sets it, which the narrowing of TypeScript does not see.
    let active = true as boolean;
    void (async () => {
      const loaded: PublishEntry[] = [];
      for (const row of rows) {
        try {
          const doc = await data.read("leaf_get", { leaf: row.leaf, site });
          const type = schema === null ? null : contentTypeOf(schema, doc.content_type);
          const problems = doc.problems.map((problem) => {
            const first = problem.path.split(/[.[]/)[0] ?? problem.path;
            const field = type?.fields.find((candidate) => candidate.handle === first);
            const label = field === undefined ? problem.path : field.label;
            return `${label}: ${tMessage(problem.key, messageArgs(problem.key, problem.args, schema))}`;
          });
          loaded.push({ row, version: doc.version, problems });
        } catch {
          loaded.push({ row, version: null, problems: [t("error.actionFailed")] });
        }
      }
      if (active) setEntries(loaded);
    })();
    return () => {
      active = false;
    };
  }, [open, rows, site, data, schema]);

  const ready = (entries ?? []).filter(
    (entry) => entry.problems.length === 0 && entry.version !== null,
  );

  const publish = async () => {
    if (busy) return;
    setBusy(true);
    const result = await runBulk(ready, (entry) =>
      data.dispatch("leaf_publish", {
        leaf: entry.row.leaf,
        site,
        base_version: entry.version ?? 1,
      }),
    );
    setBusy(false);
    const k = result.succeeded.length;
    const n = rows.length;
    if (k === n) toasts.success(t("list.bulkPublish.done", { k }));
    else toasts.warning(t("list.bulkPublish.partial", { k, n, m: n - k }));
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("list.bulkPublish.title", { n: rows.length, site: siteName })}
      closeButton
      initialFocus={cancelRef}
    >
      <ul aria-busy={entries === null ? true : undefined} className={ITEMS}>
        {(entries ?? []).map((entry) => (
          <li key={entry.row.leaf} className="flex flex-col gap-1.5 py-3.5">
            <span className="flex items-start justify-between gap-3">
              <span className="min-w-0 text-base font-medium text-text">{titleOf(entry.row)}</span>
              {entry.problems.length === 0 ? (
                <span className="flex shrink-0 items-center gap-2 text-sm leading-5 font-medium text-success">
                  <span aria-hidden="true" className="size-[7px] rounded-full bg-success" />
                  {t("list.bulkPublish.ready")}
                </span>
              ) : (
                <span className="flex shrink-0 items-center gap-1.5 rounded-sm bg-warning-subtle px-2 py-0.5 text-xs font-medium text-warning [&>svg]:size-3.5">
                  <Icon icon={CircleAlert} name="circle-alert" />
                  {t("list.bulkPublish.issues", { n: entry.problems.length })}
                </span>
              )}
            </span>
            {entry.problems.map((problem) => (
              <Link
                key={problem}
                to={`/admin/sites/${site}/leaves/${entry.row.leaf}`}
                className="flex items-center gap-1 text-sm font-medium text-danger! [&>svg]:size-3.5 [&>svg]:shrink-0"
              >
                {problem}
                <Icon icon={ArrowUpRight} name="arrow-up-right" />
              </Link>
            ))}
          </li>
        ))}
      </ul>
      {entries !== null && ready.length > 0 && ready.length < rows.length ? (
        <p className="mb-5 text-sm text-muted">{t("list.bulkPublish.onlyReady")}</p>
      ) : null}
      <DialogActions>
        <Button ref={cancelRef} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          variant="primary"
          busy={busy}
          disabled={entries === null || ready.length === 0}
          onClick={() => {
            void publish();
          }}
        >
          {t("list.bulkPublish.submit", { k: ready.length })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** "Unpublish {n} items on {site}?" with "Unpublish" and "Cancel". */
export function BulkUnpublishDialog({
  open,
  onClose,
  rows,
  site,
  siteName,
}: {
  open: boolean;
  onClose: () => void;
  rows: readonly BulkRow[];
  site: string;
  siteName: string;
}) {
  const data = useData();
  const toasts = useToasts();
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const unpublish = async () => {
    if (busy) return;
    setBusy(true);
    const result = await runBulk(rows, async (row) => {
      const doc = await data.read("leaf_get", { leaf: row.leaf, site });
      return data.dispatch("leaf_unpublish", {
        leaf: row.leaf,
        site,
        base_version: doc.version ?? 1,
      });
    });
    setBusy(false);
    const k = result.succeeded.length;
    if (k === rows.length) toasts.success(t("list.bulkUnpublish.done", { n: k }));
    else toasts.warning(t("list.bulkUnpublish.partial", { k, n: rows.length }));
    onClose();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("list.bulkUnpublish.title", { n: rows.length, site: siteName })}
      description={t("list.bulkUnpublish.text", { site: siteName })}
      closeButton
      initialFocus={cancelRef}
    >
      <DialogActions>
        <Button ref={cancelRef} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          variant="danger"
          busy={busy}
          onClick={() => {
            void unpublish();
          }}
        >
          {t("leaf.unpublish")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * "Move {n} items to the trash?": items whose subtree is used outside it are listed as "Can't
 * delete" and skipped, as are items whose delete check is refused, with the refusal's text. While
 * the delete check of an item failed for a transient reason, it is unknown, not unused, and "Move
 * to trash" waits for "Try again" (admin-architecture 11.1).
 */
export function BulkTrashDialog({
  open,
  onClose,
  rows,
  groupName,
}: {
  open: boolean;
  onClose: () => void;
  rows: readonly BulkRow[];
  groupName: string;
}) {
  const data = useData();
  const session = useSessionStore();
  const toasts = useToasts();
  const router = useAdminRouter();
  // The blocking usages of each row, or why its check could not be read.
  const [usedIn, setUsedIn] = useState<ReadonlyMap<string, number | ReadFailure> | null>(null);
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);

  /**
   * `known` with the usages of every row it holds no answer for, read one after the other: a
   * refusal is an answer, a transient failure is read again.
   */
  const readUsages = useCallback(
    async (known: ReadonlyMap<string, number | ReadFailure>) => {
      const counts = new Map(known);
      const errors: unknown[] = [];
      for (const row of rows) {
        const held = counts.get(row.leaf);
        if (held !== undefined && (typeof held === "number" || !held.retry)) continue;
        try {
          const check = await data.read("leaf_delete_check", { leaf: row.leaf });
          // `total` counts every place referencing the item, including those the user may not
          // view (omitted from `blocking`), matching the single-item delete dialog.
          counts.set(row.leaf, check.total);
        } catch (error) {
          errors.push(error);
          counts.set(row.leaf, readFailure(error));
        }
      }
      // A refused permission reads `ctx` again, once for all rows.
      const denied = errors.find(
        (error) => error instanceof AdminError && error.kind === "permission_denied",
      );
      if (denied !== undefined) afterReadFailure(data, session, denied);
      return counts;
    },
    [rows, data, session],
  );

  useEffect(() => {
    if (!open) return undefined;
    // `as boolean`: the cleanup sets it, which the narrowing of TypeScript does not see.
    let active = true as boolean;
    void readUsages(new Map()).then((counts) => {
      if (active) setUsedIn(counts);
    });
    return () => {
      active = false;
    };
  }, [open, readUsages]);

  /** "Try again": reads the checks that failed. */
  const retry = async () => {
    const known = usedIn ?? new Map<string, number | ReadFailure>();
    setUsedIn(null);
    setUsedIn(await readUsages(known));
  };

  // The first transient failure: the alert with "Try again" that the action waits for.
  const transient = rows
    .map((row) => usedIn?.get(row.leaf))
    .find((held): held is ReadFailure => typeof held === "object" && held.retry);
  const unknown = transient !== undefined;
  const deletable = rows.filter((row) => usedIn?.get(row.leaf) === 0);

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    const result = await runBulk(deletable, (row) =>
      data.dispatch("leaf_delete", { leaf: row.leaf }),
    );
    setBusy(false);
    // A failure never looks like success (11.1): the toast counts the moved rows only.
    if (result.succeeded.length > 0) {
      toasts.success(t("list.bulkTrash.done", { k: result.succeeded.length }), {
        label: t("trash.view"),
        onClick: () => {
          void router.navigate("/admin/trash");
        },
      });
    }
    if (result.failed.length > 0) toasts.error(t("error.actionFailed"));
    onClose();
  };

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t("list.bulkTrash.title", { n: rows.length })}
      description={t("list.bulkTrash.text", { group: groupName })}
      initialFocus={cancelRef}
      closeButton
      body={
        <div className="flex flex-col gap-3">
          <ul aria-busy={usedIn === null ? true : undefined} className={ITEMS}>
            {rows.map((row) => {
              const count = usedIn?.get(row.leaf);
              return (
                <li key={row.leaf} className="flex flex-col gap-1 py-3">
                  <span className="text-base font-medium text-text">{titleOf(row)}</span>
                  {typeof count === "number" && count > 0 ? (
                    <span className="flex items-center gap-1.5 text-sm text-warning [&>svg]:size-3.5">
                      <Icon icon={TriangleAlert} name="triangle-alert" />
                      {t("list.bulkTrash.skipped", { n: count })}
                    </span>
                  ) : typeof count === "object" && !count.retry ? (
                    <span className="text-sm text-danger">{count.text}</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {transient === undefined ? null : (
            <ReadFailureAlert
              failure={transient}
              onRetry={() => {
                void retry();
              }}
            />
          )}
        </div>
      }
    >
      <Button ref={cancelRef} onClick={onClose}>
        {t("common.cancel")}
      </Button>
      <Button
        variant="danger"
        busy={busy}
        disabled={usedIn === null || unknown || deletable.length === 0}
        onClick={() => {
          void remove();
        }}
      >
        {t("common.moveToTrash")}
      </Button>
    </AlertDialog>
  );
}
