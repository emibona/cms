import { clsx } from "clsx";
import { EditorBar, UNDER_BAR } from "../app/ActionBar";
import { CircleDashed, Eye, Link2, PanelRight, Pencil } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { siteAccess } from "../app/access";
import { useAdminRouter } from "../app/adminRouter";
import { useCurrentSite } from "../app/currentSite";
import { DetailsPanel } from "../app/DetailsPanel";
import { DetailsSection } from "../app/DetailsSection";
import { previousScreen } from "../app/history";
import { saveAndPublish } from "../app/LeafWorkflow";
import { panelUrl } from "../app/panelQuery";
import type { ViewProps } from "../app/views";
import { useData } from "../data/context";
import {
  contentTypeOf,
  useSchema,
  type ContentTypeDescription,
  type SchemaDescription,
} from "../data/schema";
import { useSession, useSessionStore } from "../data/session";
import { useVersionWatcher } from "../data/version";
import { controlId } from "../form/Field";
import { useUnsavedGuard } from "../form/guard";
import { LeafFormView } from "../form/LeafFormView";
import { SLUG_PATH } from "../form/types";
import { createLeafForm, useFormState, useLeafForm, type LeafForm } from "../form/model";
import { SlugField, SlugPath } from "../form/SlugField";
import { blankFields } from "../form/blank";
import { t, useLanguage } from "../i18n";
import { RAIL, useMediaQuery, WIDE } from "../lib/media";
import { isShortcut, modalOpen } from "../lib/shortcuts";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { useToasts } from "../ui/Toast";

const DETAILS_ID = "leaf-details";

interface ParentSummary {
  leaf: string;
  title: string;
  path: string | null;
}

function Guard({ form, title }: { form: LeafForm; title: string }) {
  const dirty = useFormState(form, (state) => state.dirty);
  return useUnsavedGuard(dirty, title);
}

function Creator({
  schema,
  type,
  site,
  parent,
  props,
}: {
  schema: SchemaDescription;
  type: ContentTypeDescription;
  site: string;
  parent: ParentSummary | null;
  props: Record<string, unknown>;
}) {
  const router = useAdminRouter();
  const data = useData();
  const session = useSession();
  const sessionStore = useSessionStore();
  useLanguage();
  const place = useCurrentSite();
  const toasts = useToasts();
  const watcher = useVersionWatcher();
  const typeLabel = type.label;
  const breadcrumb = (props["breadcrumb"] ?? {}) as { panel?: string | null };
  const mayPublish = siteAccess(session, site)?.leaf_actions.includes("publish") ?? false;

  const [values] = useState(() => ({ slug: "", fields: blankFields(type) }));
  const form = useLeafForm(values, (api) =>
    createLeafForm({
      schema,
      contentType: type.handle,
      values,
      baseVersion: null,
      site,
      parent: parent?.leaf ?? null,
      data,
      toasts,
      followSlug: true,
      texts: {
        saveFailed: () => t("toast.saveFailed"),
        denied: () => t("error.actionDenied"),
        created: () => t("toast.created", { type: typeLabel }),
        published: () => t("toast.published", { site: place?.site.name ?? site }),
      },
      navigate: async (to, opts) => {
        router.setGuard(null);
        await router.navigate(to, opts);
      },
      refreshSession: () => (sessionStore === null ? undefined : sessionStore.refresh(data)),
      schemaStale: () => watcher?.isStale() === true,
      api,
    }),
  );
  const title = useTitle(form, type.title);

  // The title takes focus once the screen is shown.
  useEffect(() => {
    document.getElementById(controlId([{ field: type.title }]))?.focus();
  }, [type.title]);

  // Mod+S saves, wherever focus is on the screen; a dialog over the screen keeps the key from it.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isShortcut(event, "s")) return;
      event.preventDefault();
      if (!modalOpen()) void form.saveNow();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [form]);

  // Busy from the create until the created leaf is open, through the publish of "Save and publish".
  const busy = useFormState(
    form,
    (state) => state.save.phase === "saving" || state.created !== null,
  );
  const cancelTarget =
    previousScreen() ??
    (breadcrumb.panel === null || breadcrumb.panel === undefined
      ? `/admin/sites/${site}`
      : panelUrl(site, breadcrumb.panel));
  const heading = t("leaf.create.title", { type: typeLabel });
  const phone = !useMediaQuery(RAIL);
  const wide = useMediaQuery(WIDE);
  // Beside the form when there is room, below it on a phone, and over the screen in between.
  const tablet = !phone && !wide;
  const [detailsOpen, setDetailsOpen] = useState(false);
  if (!tablet && detailsOpen) setDetailsOpen(false);
  const editSlug = useRef(false);
  useEffect(() => {
    if (!detailsOpen || !editSlug.current) return;
    editSlug.current = false;
    document.getElementById(controlId(SLUG_PATH))?.focus();
  }, [detailsOpen]);
  const fullLabel = useMediaQuery("(width >= 28rem)");
  const preview = (
    <>
      <Button
        variant="ghost"
        className="max-md:w-control max-md:px-0"
        aria-disabled
        aria-describedby="create-preview-reason"
      >
        <Icon icon={Eye} name="eye" />
        <span className="max-md:sr-only">{t("leaf.preview")}</span>
      </Button>
      <span id="create-preview-reason" className="sr-only">
        {t("leaf.create.previewReason")}
      </span>
    </>
  );

  return (
    <section className="flex flex-col">
      <EditorBar
        title={heading}
        actions={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                void router.navigate(cancelTarget);
              }}
            >
              {t("common.cancel")}
            </Button>
            {phone ? null : preview}
            {tablet ? (
              <Button
                id={DETAILS_ID}
                className="w-control px-0"
                title={t("leaf.details")}
                aria-haspopup="dialog"
                aria-expanded={detailsOpen}
                onClick={() => {
                  setDetailsOpen(true);
                }}
              >
                <Icon icon={PanelRight} name="panel-right" />
                <span className="sr-only">{t("leaf.details")}</span>
              </Button>
            ) : null}
            <Button
              variant={mayPublish ? "secondary" : "primary"}
              busy={busy}
              className="max-md:flex-1"
              onClick={() => {
                void form.saveNow();
              }}
            >
              {t("leaf.save")}
            </Button>
            {mayPublish ? (
              <Button
                variant="primary"
                busy={busy}
                onClick={() => {
                  void form.publish();
                }}
                {...saveAndPublish(fullLabel)}
              />
            ) : null}
          </>
        }
        // A phone has no room for it among the actions, so it stands beside the title.
        menu={phone ? preview : null}
      />
      <div
        className={clsx(
          "-mx-gutter -mb-gutter flex flex-col pb-dock xl:flex-row",
          UNDER_BAR.minHeight,
        )}
      >
        <div className="min-w-0 flex-1 px-gutter pt-4 pb-6">
          <div className="mx-auto max-w-209">
            <LeafFormView
              form={form}
              title={title === "" ? t("common.untitled") : title}
              readOnly={false}
              editShared
              groupName={place?.group.name ?? ""}
              leaf={null}
              onRevealSlug={() => {
                if (tablet) setDetailsOpen(true);
              }}
            />
          </div>
        </div>
        {tablet && type.routable ? (
          <div className="sticky bottom-0 flex min-h-14 items-center gap-2.5 border-t border-border-default bg-surface-subtle px-gutter">
            <span className="shrink-0 text-muted">
              <Icon icon={Link2} name="link-2" />
            </span>
            <SlugPath form={form} parentPath={parent?.path ?? ""} />
            <Button
              variant="link"
              className="ml-auto shrink-0"
              onClick={() => {
                editSlug.current = true;
                setDetailsOpen(true);
              }}
            >
              {t("leaf.editSlug")}
              <Icon icon={Pencil} name="pencil" />
            </Button>
          </div>
        ) : null}
        <DetailsPanel
          column={wide}
          below={phone}
          open={detailsOpen}
          onClose={() => {
            setDetailsOpen(false);
          }}
          fallbackFocus={() => document.getElementById(DETAILS_ID)}
        >
          <DetailsSection title={t("details.status")} data-section="status">
            <div className="flex flex-col gap-1">
              <p className="flex items-center gap-2 text-base text-text">
                <span className="inline-flex text-muted">
                  <Icon icon={CircleDashed} name="circle-dashed" />
                </span>
                {t("leaf.notSaved")}
              </p>
              <p className="text-sm text-muted">{t("leaf.create.previewReason")}</p>
            </div>
          </DetailsSection>
          {type.routable ? (
            <DetailsSection title={t("details.url")} data-section="url">
              <SlugField form={form} parentPath={parent?.path ?? ""} disabled={false} />
            </DetailsSection>
          ) : null}
        </DetailsPanel>
      </div>
      <Guard form={form} title={title === "" ? t("common.untitled") : title} />
    </section>
  );
}

/** The title the user typed, for the guard's text. */
function useTitle(form: LeafForm, titleHandle: string): string {
  const value = useFormState(form, () => form.values.fields[titleHandle]);
  return typeof value === "string" ? value : "";
}

/**
 * The view `leaf.create`: a new leaf of a content type under a parent, on the current site. The
 * slug follows the title until it is edited by hand. "Save" creates the leaf as a draft on this
 * site only and opens it.
 */
export default function View({ props }: ViewProps) {
  const router = useAdminRouter();
  const screen = router.useScreen();
  const schema = useSchema();
  const site = screen.params["site"] ?? "";
  const contentType = typeof props["content_type"] === "string" ? props["content_type"] : "";
  const parent = (props["parent"] ?? null) as ParentSummary | null;
  const type = schema === null ? null : contentTypeOf(schema, contentType);
  if (schema === null || type === null) return <section />;
  return (
    <Creator
      key={`${site}/${contentType}/${parent?.leaf ?? ""}`}
      schema={schema}
      type={type}
      site={site}
      parent={parent}
      props={props}
    />
  );
}
