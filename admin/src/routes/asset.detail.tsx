import { Copy, Ellipsis, ExternalLink, Link2, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { hasCapability } from "../app/access";
import { afterReadFailure, readFailure, type ReadFailure } from "../app/actions";
import { EditorBar } from "../app/ActionBar";
import { useAdminRouter } from "../app/adminRouter";
import { useRestoreAssets } from "../app/AssetDialogs";
import { AssetThumb, fileTypeName } from "../app/AssetThumb";
import { ReadFailureAlert } from "../app/ReadFailureAlert";
import { UsageList, usageLabel } from "../app/UsageList";
import type { ViewProps } from "../app/views";
import { useData } from "../data/context";
import type { ReadAssetUsagesOutput } from "../data/contract.gen";
import { AdminError } from "../data/errors";
import { siteOf, useSchema } from "../data/schema";
import { useSession, useSessionStore } from "../data/session";
import { AssetConflicts, AssetMetaForm, libraryUrl } from "../form/asset/AssetForm";
import { cropPreviews, FocalPointEditor } from "../form/asset/FocalPoint";
import {
  createAssetForm,
  useAssetForm,
  useAssetFormState,
  type AssetDoc,
} from "../form/asset/model";
import { useUnsavedGuard } from "../form/guard";
import { t, useLanguage } from "../i18n";
import { formatDate, formatDimensions, formatFileSize } from "../i18n/format";
import { RAIL, useMediaQuery } from "../lib/media";
import { isShortcut, modalOpen } from "../lib/shortcuts";
import { actorName } from "../state/conflict";
import { AlertDialog } from "../ui/AlertDialog";
import { Button, buttonClass } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Menu } from "../ui/Menu";
import { TabBar } from "../ui/Tabs";
import { useToasts } from "../ui/Toast";

type Usages = ReadAssetUsagesOutput.Root;

type BlockedUsages =
  | { kind: "initial" }
  | { kind: "loaded"; usages: Usages }
  | { kind: "failed"; failure: ReadFailure };

const NO_USAGES: Usages = { total: 0, hidden: 0, items: [] };

/** The view `asset.detail`: an asset's focal point, metadata per site, usage and deletion. */
export default function View({ props }: ViewProps) {
  const asset = props["asset"] as AssetDoc | undefined;
  const usages = (props["usages"] ?? NO_USAGES) as Usages;
  const preview = (props["preview"] ?? null) as string | null;
  if (asset === undefined) return null;
  return <Detail asset={asset} usages={usages} preview={preview} />;
}

/**
 * The links to the leaves that use an asset: "{title} · {site} · {field paths}", the paths labelled
 * by their schema paths, so they render at once without reading any document; the first 20, then
 * "and {count} more" for the rest and for the places the user may not view.
 */
function UsageLinks({ usages: { items, total } }: { usages: Usages }) {
  const schema = useSchema();
  const language = useLanguage();
  const siteName = (handle: string) =>
    (schema === null ? null : siteOf(schema, handle))?.site.name ?? handle;
  return (
    <UsageList
      total={total}
      entries={items.map((item) => {
        const labels = [
          ...new Set(
            item.schema_paths.map((path) => usageLabel(schema, item.content_type, path, language)),
          ),
        ];
        const title = item.title === "" ? t("common.untitled") : item.title;
        return {
          key: `${item.leaf}-${item.site}`,
          to: `/admin/sites/${item.site}/leaves/${item.leaf}`,
          title,
          contentType: item.content_type,
          detail: `${siteName(item.site)} · ${labels.join(", ")}`,
        };
      })}
    />
  );
}

/** "Used in" with how many places, and the links to them. */
function UsedIn({ usages }: { usages: Usages }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="flex items-center gap-2.5 text-lg font-semibold text-text">
        {t("leaf.usedIn")}{" "}
        <span className="rounded-sm bg-surface-sunken px-2 py-[3px] text-xs font-medium tracking-normal text-body">
          {usages.total}
        </span>
      </h2>
      {usages.total === 0 ? (
        <p className="text-base text-muted">{t("asset.notUsed")}</p>
      ) : (
        <UsageLinks usages={usages} />
      )}
    </section>
  );
}

/** What the file is, and who uploaded it. */
function Info({ asset, action }: { asset: AssetDoc; action: ReactNode }) {
  const facts = [
    [t("assets.col.type"), fileTypeName(asset.file_type)],
    [t("assets.col.size"), formatFileSize(asset.size)],
    [
      t("assets.col.dimensions"),
      asset.width === null || asset.height === null
        ? t("common.dash")
        : `${formatDimensions(asset.width, asset.height)} px`,
    ],
  ];
  return (
    <section className="flex flex-col gap-2.5 border-t border-border-default pt-5">
      <div className="flex items-center justify-between gap-2.5">
        <h2 className="text-md font-semibold text-text">{t("asset.info")}</h2>
        {action}
      </div>
      <dl className="flex flex-col gap-2.5">
        {facts.map(([name, value]) => (
          <div key={name} className="flex items-center justify-between gap-4">
            <dt className="text-sm text-muted">{name}</dt>
            <dd className="text-base font-medium text-body">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted">
        {t("asset.uploaded", {
          date: formatDate(asset.created_at),
          name: actorName(asset.uploaded_by),
        })}
      </p>
    </section>
  );
}

const FORM_ID = "asset-form";
const MORE_ID = "asset-more";

/** The parts of the screen: beside each other, and on a phone one at a time, as tabs. */
type Part = "image" | "details" | "usage";

function Detail({
  asset,
  usages,
  preview,
}: {
  asset: AssetDoc;
  usages: Usages;
  /** The image of the focal point editor: the original fitted inside 1600 × 800 (4.3). */
  preview: string | null;
}) {
  const data = useData();
  const router = useAdminRouter();
  const session = useSession();
  const sessionStore = useSessionStore();
  const toasts = useToasts();
  const form = useAssetForm(() =>
    createAssetForm({
      asset,
      data,
      toasts,
      onSaved: () => {
        toasts.success(t("asset.saved"));
      },
      onNoChanges: () => {
        toasts.success(t("toast.noChanges"));
      },
      onFailed: (_error, retry) => {
        toasts.persistent(t("toast.saveFailed"), retry);
      },
    }),
  );
  // The screen reloads after each action: a newer copy becomes the base of a clean form.
  useEffect(() => {
    form.load(asset);
  }, [form, asset]);

  const dirty = useAssetFormState(form, (state) => state.dirty);
  const focal = useAssetFormState(form, (state) => state.values.focal_point);
  const guard = useUnsavedGuard(dirty, asset.filename);
  const mayEdit = hasCapability(session, "assets.edit");
  const mayDelete = hasCapability(session, "assets.delete");

  const phone = !useMediaQuery(RAIL);
  const [part, setPart] = useState<Part>("image");
  const problems = useAssetFormState(form, (state) => state.problems);
  const saving = useAssetFormState(form, (state) => state.save === "saving");
  /** Saves; a problem of a part that is not shown brings that part up. */
  const save = useCallback(async () => {
    if (await form.save()) return;
    const paths = Object.keys(form.getState().problems);
    if (paths.length > 0)
      setPart(paths.every((path) => path === "focal_point") ? "image" : "details");
  }, [form]);

  // Mod+S saves, wherever focus is on the screen; a dialog over the screen keeps the key from it.
  useEffect(() => {
    if (!mayEdit) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isShortcut(event, "s")) return;
      event.preventDefault();
      if (!modalOpen()) void save();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [save, mayEdit]);

  const previews = useMemo(() => cropPreviews(asset), [asset]);

  const [showUsage, setShowUsage] = useState(false);
  const restore = useRestoreAssets();
  const [deleting, setDeleting] = useState<"confirm" | "blocked" | null>(null);
  // The "can't be deleted" dialog lists the usages of "Used in", unless a refused delete brought
  // newer ones or failed to read them.
  const [blockedState, setBlockedState] = useState<BlockedUsages>({ kind: "initial" });
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const retryingBlocked = useRef(false);
  const blockedUsages =
    blockedState.kind === "initial"
      ? usages
      : blockedState.kind === "loaded"
        ? blockedState.usages
        : null;

  const loadBlockedUsages = async (retrying = false) => {
    if (retrying && retryingBlocked.current) return;
    retryingBlocked.current = true;
    try {
      setBlockedState({
        kind: "loaded",
        usages: await data.read("asset_usages", { asset: asset.id }),
      });
      if (retrying) closeRef.current?.focus();
    } catch (error) {
      const failure = readFailure(error);
      setBlockedState({ kind: "failed", failure });
      afterReadFailure(data, sessionStore, error);
      if (retrying && !failure.retry) closeRef.current?.focus();
    } finally {
      retryingBlocked.current = false;
    }
  };

  const startDelete = () => {
    if (usages.total > 0) {
      setBlockedState({ kind: "initial" });
      setDeleting("blocked");
    } else {
      setDeleting("confirm");
    }
  };
  const confirmDelete = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await data.dispatch("asset_delete", { asset: asset.id });
      setDeleting(null);
      // The asset is in the trash: its edits cannot be saved, so nothing guards them.
      router.setGuard(null);
      await router.navigate(libraryUrl(asset.folder));
      toasts.success(t("asset.trash.done", { filename: asset.filename }), restore([asset]));
    } catch (error) {
      if (error instanceof AdminError && error.kind === "in_use") {
        await loadBlockedUsages();
        setDeleting("blocked");
      } else {
        setDeleting(null);
        toasts.error(t("error.actionFailed"));
      }
    } finally {
      setBusy(false);
    }
  };

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(asset.url);
      toasts.success(t("asset.urlCopied"));
    } catch {
      toasts.error(t("error.actionFailed"));
    }
  };

  const image = asset.kind === "image" && focal !== null;
  const detailProblems = Object.keys(problems).filter((path) => path !== "focal_point").length;
  const parts: { value: Part; label: string; badge?: string }[] = [
    { value: "image", label: image ? t("asset.focalPoint") : t("asset.tab.preview") },
    {
      value: "details",
      label: t("asset.tab.details"),
      ...(detailProblems === 0 ? {} : { badge: String(detailProblems) }),
    },
    { value: "usage", label: t("asset.tab.usage") },
  ];
  /** A part as the panel of its tab, on a phone; it stays mounted while another one shows. */
  const panel = (value: Part) =>
    phone
      ? {
          role: "tabpanel",
          "aria-label": parts.find((entry) => entry.value === value)?.label,
          hidden: part !== value,
        }
      : {};
  const copy = (full: boolean) => (
    <Button
      variant={full ? "secondary" : "link"}
      className={full ? "flex-1" : undefined}
      onClick={() => {
        void copyUrl();
      }}
    >
      {full ? <Icon icon={Copy} name="copy" /> : null}
      {t("asset.copyUrl")}
      {full ? null : <Icon icon={Copy} name="copy" />}
    </Button>
  );

  return (
    <section className="flex flex-col">
      <EditorBar
        title={asset.filename}
        actions={
          <>
            {phone ? (
              copy(true)
            ) : usages.total === 0 ? (
              <span className="px-3 text-base text-muted">{t("asset.notUsed")}</span>
            ) : (
              <Button
                variant="ghost"
                aria-haspopup="dialog"
                onClick={() => {
                  setShowUsage(true);
                }}
              >
                <Icon icon={Link2} name="link-2" />
                {t("asset.usedCount", { n: usages.total })}
              </Button>
            )}
            {mayEdit ? (
              <Button
                type="submit"
                form={FORM_ID}
                variant="primary"
                busy={saving}
                className="order-last max-md:flex-1"
              >
                {t("leaf.save")}
              </Button>
            ) : null}
          </>
        }
        menu={
          mayDelete ? (
            <Menu
              label={t("assets.folderActions", { folder: asset.filename })}
              triggerId={MORE_ID}
              triggerClassName={buttonClass(
                "ghost",
                "w-control px-0! data-popup-open:bg-surface-sunken",
              )}
              trigger={<Icon icon={Ellipsis} name="ellipsis" size={20} />}
              sheetTitle={asset.filename}
              items={[
                {
                  label: t("asset.delete"),
                  icon: Trash2,
                  danger: true,
                  onSelect: startDelete,
                },
              ]}
            />
          ) : null
        }
      />

      {phone ? (
        <TabBar
          label={asset.filename}
          value={part}
          tabs={parts}
          onValueChange={setPart}
          className="-mx-gutter border-b border-border-default bg-surface px-gutter"
        />
      ) : null}

      <div className="-mx-gutter -mb-gutter flex pb-dock max-lg:flex-col lg:min-h-[calc(100dvh-var(--spacing-header)-var(--bar-height,var(--spacing-bar)))]">
        <div {...panel("image")} className="min-w-0 flex-1 px-gutter py-6.5 max-md:py-4">
          {image ? (
            <FocalPointEditor
              // The screen's bounded preview, sharp at density 2: the original can be 50 MB.
              src={preview ?? asset.thumbnail_url ?? asset.url}
              // The preview is made on its first request, which the server can refuse or fail.
              fallbackSrc={asset.thumbnail_url}
              previewSrc={asset.thumbnail_url ?? asset.url}
              alt={asset.filename}
              value={focal}
              disabled={!mayEdit}
              previews={previews}
              onChange={(point) => {
                form.set("focal_point", point);
              }}
            />
          ) : (
            <div className="flex flex-col items-center gap-4">
              <AssetThumb
                url={asset.thumbnail_url}
                alt={asset.filename}
                kind={asset.kind}
                badge={fileTypeName(asset.file_type)}
                large
                className="h-104 w-full object-contain max-md:h-58"
              />
              <a
                href={asset.url}
                target="_blank"
                rel="noreferrer"
                className={buttonClass("secondary")}
              >
                {t("asset.openFile")}
                <Icon icon={ExternalLink} name="external-link" />
              </a>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-col gap-4 border-border-default bg-surface-subtle px-gutter py-6 max-lg:border-t max-md:border-t-0 max-md:bg-surface max-md:py-4 lg:w-90 lg:border-l lg:px-6 xl:w-112.5 xl:px-7">
          <div {...panel("details")}>
            <AssetMetaForm
              form={form}
              id={FORM_ID}
              onSubmit={() => {
                void save();
              }}
            />
          </div>
          <div {...panel("usage")} className="flex flex-col gap-5">
            {phone ? <UsedIn usages={usages} /> : null}
            <Info asset={asset} action={phone ? null : copy(false)} />
          </div>
        </div>
      </div>

      <AssetConflicts
        form={form}
        exit={t("conflict.trashed.goTo", { panel: t("nav.assets") })}
        onExit={() => {
          // The asset is in the trash: its edits cannot be saved, so nothing guards them.
          router.setGuard(null);
          void router.navigate(libraryUrl(asset.folder));
        }}
      />
      <Dialog
        open={showUsage && !phone}
        onOpenChange={setShowUsage}
        title={t("asset.usage")}
        variant="sheet"
        closeButton
      >
        <UsedIn usages={usages} />
      </Dialog>

      <AlertDialog
        open={deleting === "confirm"}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t("asset.trash.title", { filename: asset.filename })}
        description={t("asset.trash.text")}
        closeButton
        initialFocus={cancelRef}
      >
        <Button
          ref={cancelRef}
          onClick={() => {
            setDeleting(null);
          }}
        >
          {t("common.cancel")}
        </Button>
        <Button
          variant="danger"
          busy={busy}
          onClick={() => {
            void confirmDelete();
          }}
        >
          {t("common.moveToTrash")}
        </Button>
      </AlertDialog>
      <AlertDialog
        open={deleting === "blocked"}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t("asset.cantDelete", { filename: asset.filename })}
        description={
          blockedUsages === null ? undefined : t("asset.usedPlaces", { n: blockedUsages.total })
        }
        initialFocus={closeRef}
        body={
          blockedState.kind === "failed" ? (
            <ReadFailureAlert
              failure={blockedState.failure}
              onRetry={() => {
                void loadBlockedUsages(true);
              }}
            />
          ) : (
            <UsedIn usages={blockedState.kind === "loaded" ? blockedState.usages : usages} />
          )
        }
      >
        <Button
          ref={closeRef}
          onClick={() => {
            setDeleting(null);
          }}
        >
          {t("common.close")}
        </Button>
      </AlertDialog>
      {guard}
    </section>
  );
}
