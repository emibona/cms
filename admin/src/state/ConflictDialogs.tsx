import { clsx } from "clsx";
import { Download, Info } from "lucide-react";
import { useRef, useSyncExternalStore } from "react";
import { contentTypeOf, type SchemaDescription } from "../data/schema";
import type { LeafForm } from "../form/model";
import { t } from "../i18n";
import { formatTime } from "../i18n/format";
import { AlertDialog } from "../ui/AlertDialog";
import { Avatar, initials } from "../ui/Avatar";
import { Banner } from "../ui/Banner";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { InlineError } from "../ui/InlineError";
import { Notice } from "../ui/Notice";
import {
  actorName as nameOf,
  changesFile,
  SLUG_KEY,
  type Conflict,
  type LeafConflict,
  type Newer,
  type Theirs,
} from "./conflict";
import type { Presence } from "./presence";

function timeOf(newer: Newer): string {
  return newer.at === null ? "" : formatTime(newer.at);
}

/** Offers a text file for saving, without a request: an object URL behind a download link. */
export function offerDownload(name: string, json: string): void {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 0);
}

function useConflictState<T extends Theirs>(conflict: Conflict<T>) {
  return useSyncExternalStore(conflict.subscribe, conflict.getState);
}

/** "{actor} saved a newer version at {time}." with "Review now", while the form is dirty. */
export function ConflictBanner<T extends Theirs>({ conflict }: { conflict: Conflict<T> }) {
  const { banner } = useConflictState(conflict);
  if (banner === null) return null;
  return (
    <Banner
      tone="warning"
      title={t("conflict.text", { actor: nameOf(banner.actor), time: timeOf(banner) })}
      actions={
        <Button
          size="sm"
          onClick={() => {
            void conflict.openDialog();
          }}
        >
          {t("conflict.reviewNow")}
        </Button>
      }
    >
      {t("conflict.review")}
    </Banner>
  );
}

/** One row of the conflict dialog: its heading and the labels of the fields it is about. */
function FieldList({
  id,
  title,
  keys,
  label,
  both = false,
}: {
  id: string;
  title: string;
  keys: readonly string[];
  label: (key: string) => string;
  /** These fields need a choice, so they stand out. */
  both?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border-default py-3.5">
      <h3 id={id} className="text-base font-medium wrap-anywhere text-body">
        {title}
      </h3>
      <ul aria-labelledby={id} className="flex flex-wrap gap-1.5 empty:hidden">
        {keys.map((key) => (
          <li
            key={key}
            className={clsx(
              "rounded-sm px-2 py-[3px] text-xs font-medium",
              both ? "bg-warning-subtle text-warning" : "bg-surface-sunken text-body",
            )}
          >
            {label(key)}
          </li>
        ))}
      </ul>
      {keys.length === 0 ? (
        <p aria-hidden="true" className="text-sm text-muted">
          {t("conflict.none")}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The conflict dialog ("This item changed while you were editing") and the trashed dialog ("This
 * item was moved to the trash") of a form, over its conflict flow (7.3).
 */
export function ConflictDialogs<T extends Theirs>({
  conflict,
  label,
  changes,
  exit,
  onExit,
}: {
  conflict: Conflict<T>;
  /** The label of a key of the dialog's lists. */
  label: (key: string) => string;
  /** The file "Download my changes" offers, built from the form. */
  changes: () => { name: string; json: string };
  /** The label of the trashed dialog's way out: "Go to {name}", or "Close" (7.3). */
  exit: string;
  onExit: () => void;
}) {
  const state = useConflictState(conflict);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const downloadRef = useRef<HTMLButtonElement>(null);
  const dialog = state.dialog;
  const newer = dialog?.newer ?? { actor: null, at: null };
  const actor = nameOf(newer.actor);
  const trashed = state.trashed;
  const trashActor = trashed === null ? "" : nameOf(trashed.actor);
  return (
    <>
      <AlertDialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) conflict.cancel();
        }}
        title={t("conflict.title")}
        description={
          <span className="flex items-center gap-2.5">
            {actor === "" ? null : <Avatar name={actor} current={false} />}
            {t("conflict.text", { actor, time: timeOf(newer) })}
          </span>
        }
        closeButton
        initialFocus={cancelRef}
        body={
          <div className="flex flex-col gap-4.5">
            {dialog?.phase === "ready" ? (
              <>
                <div className="border-t border-border-default">
                  <FieldList
                    id="conflict-both"
                    title={t("conflict.both")}
                    keys={dialog.view.both}
                    label={label}
                    both
                  />
                  <FieldList
                    id="conflict-theirs"
                    title={t("conflict.onlyTheirs", { actor })}
                    keys={dialog.view.onlyTheirs}
                    label={label}
                  />
                </div>
                <Notice tone="info" icon={Info}>
                  {t("conflict.mergeTitle")}
                  <span className="mt-1 block text-sm font-normal text-body">
                    {t("conflict.mergeText")}
                  </span>
                </Notice>
              </>
            ) : dialog?.phase === "failed" ? (
              <div className="flex flex-col items-start gap-2">
                <InlineError>{t("conflict.loadFailed")}</InlineError>
                <Button
                  onClick={() => {
                    void conflict.openDialog(newer);
                  }}
                >
                  {t("common.tryAgain")}
                </Button>
              </div>
            ) : (
              <p aria-busy="true" className="text-sm text-muted" />
            )}
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              <Button
                variant="link"
                disabled={dialog?.phase !== "ready"}
                className="not-disabled:text-body! not-disabled:hover:text-text!"
                onClick={() => {
                  void conflict.overwrite();
                }}
              >
                {t("conflict.overwrite")}
              </Button>
              <Button
                variant="link"
                disabled={dialog?.phase !== "ready"}
                className="not-disabled:text-danger!"
                onClick={() => {
                  conflict.discard();
                }}
              >
                {t("conflict.discard")}
              </Button>
            </div>
          </div>
        }
      >
        <Button
          ref={cancelRef}
          onClick={() => {
            conflict.cancel();
          }}
        >
          {t("common.cancel")}
        </Button>
        <Button
          variant="primary"
          disabled={dialog?.phase !== "ready"}
          onClick={() => {
            conflict.merge();
          }}
        >
          {t("conflict.merge")}
        </Button>
      </AlertDialog>
      <AlertDialog
        open={trashed !== null}
        onOpenChange={() => {
          // The item is gone: the dialog stays until the user leaves.
        }}
        title={t("conflict.trashed.title")}
        description={
          trashed === null
            ? ""
            : trashActor === "" || trashed.at === null
              ? // The read only said the item is gone: nobody is named.
                t("conflict.trashed.textUnknown")
              : t("conflict.trashed.text", { actor: trashActor, time: timeOf(trashed) })
        }
        initialFocus={downloadRef}
      >
        <Button onClick={onExit}>{exit}</Button>
        <Button
          ref={downloadRef}
          variant="primary"
          onClick={() => {
            const file = changes();
            offerDownload(file.name, file.json);
          }}
        >
          <Icon icon={Download} name="download" />
          {t("conflict.trashed.download")}
        </Button>
      </AlertDialog>
    </>
  );
}

/** The conflict and trashed dialogs of a leaf form: field labels of its content type. */
export function LeafConflictDialogs({
  conflict,
  form,
  schema,
  goTo,
  onGoTo,
}: {
  conflict: LeafConflict;
  form: LeafForm;
  schema: SchemaDescription;
  /** The leaf's panel, or its site when it is in no panel: the name in "Go to {name}". */
  goTo: string;
  /** Leaves for that panel or site, without the unsaved-changes guard. */
  onGoTo: () => void;
}) {
  const fields = contentTypeOf(schema, form.contentType)?.fields ?? [];
  const label = (key: string) => {
    if (key === SLUG_KEY) return t("leaf.slug");
    const field = fields.find((candidate) => candidate.handle === key);
    return field === undefined ? key : field.label;
  };
  return (
    <ConflictDialogs
      conflict={conflict}
      label={label}
      changes={() =>
        changesFile({
          leaf: form.leaf ?? "",
          site: form.site,
          contentType: form.contentType,
          baseVersion: form.baseVersion,
          values: form.values,
          savedAt: new Date().toISOString(),
        })
      }
      exit={t("conflict.trashed.goTo", { panel: goTo })}
      onExit={onGoTo}
    />
  );
}

/** The group "Also here": the other users who have the leaf open, by their initials. */
export function AlsoHere({ presence }: { presence: Presence | null }) {
  const state = useSyncExternalStore(
    presence?.subscribe ?? (() => () => {}),
    presence?.getState ?? (() => EMPTY),
  );
  if (state.present.length === 0) return null;
  return (
    <div role="group" aria-label={t("presence.label")} className="flex items-center -space-x-1">
      {state.present.map((user) => (
        <span
          key={user.user}
          role="img"
          aria-label={user.name}
          title={user.name}
          className="inline-flex size-6.5 items-center justify-center rounded-full border-2 border-surface bg-accent-subtle text-xs max-xl:size-5.5 max-xl:border font-semibold text-text"
        >
          {initials(user.name)}
        </span>
      ))}
    </div>
  );
}

const EMPTY = { present: [] } as const;
