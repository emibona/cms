import { clsx } from "clsx";
import { Ellipsis, Images, Pencil, Plus, Trash2, TriangleAlert, Upload, X } from "lucide-react";
import { lazy, Suspense, useRef, useState } from "react";
import { hasCapability } from "../../app/access";
import { AssetThumb } from "../../app/AssetThumb";
import { useUploadQueue } from "../../app/uploads";
import { UploadsPanel } from "../../app/UploadsPanel";
import { useData } from "../../data/context";
import { siteOf } from "../../data/schema";
import { useSession } from "../../data/session";
import type { UploadedAsset } from "../../data/upload";
import { t, useLanguage } from "../../i18n";
import { formatDimensions } from "../../i18n/format";
import { RAIL, useMediaQuery } from "../../lib/media";
import { Button, IconButton } from "../../ui/Button";
import { Icon } from "../../ui/Icon";
import { Menu } from "../../ui/Menu";
import { AssetPicker } from "../asset/AssetPicker";
import { DASHED } from "../blocks/ItemList";
import { useControlProps, useFieldValue, useFormContext, useRenderProbe } from "../Field";
import { useFormState } from "../model";
import { toFormName } from "../paths";
import { useEmptied } from "../references/emptied";
import { RowList } from "../references/RowList";
import { assetSummaryOf, type AssetSummary } from "../refs";
import type { FieldProps } from "../registry";

/** Loads with the asset's form when an asset is first opened, so an editor does not carry it. */
const AssetSlideOver = lazy(() =>
  import("../asset/AssetSlideOver").then((module) => ({ default: module.AssetSlideOver })),
);

function idsOf(value: unknown): string[] {
  return (
    Array.isArray(value)
      ? (value as unknown[])
      : value === null || value === undefined
        ? []
        : [value]
  ).filter((id): id is string => typeof id === "string");
}

/**
 * What a card or a row shows of an asset: its thumbnail, file name, size in pixels and alt text on
 * the site, or that it has none. "Missing item" for an asset that is gone.
 */
function AssetText({
  id,
  summary,
  siteName,
  row = false,
  onEdit,
}: {
  id: string;
  summary: AssetSummary | null | undefined;
  siteName: string;
  /** A row of several assets, whose thumbnail is smaller. */
  row?: boolean;
  /** Opens the asset, at its alt text from "Add alt text"; for a user who may edit it. */
  onEdit?: ((atAlt: boolean) => void) | undefined;
}) {
  const size = row
    ? "h-10 w-14 shrink-0 rounded-sm"
    : "h-[52px] w-[74px] shrink-0 rounded-sm max-md:h-[46px] max-md:w-[52px]";
  if (summary === null) {
    return (
      <>
        <span className={`${size} flex items-center justify-center bg-warning-subtle text-warning`}>
          <Icon icon={TriangleAlert} name="warning" />
        </span>
        <span className="min-w-0 flex-1 text-base font-medium text-text">
          {t("relation.missing")}
        </span>
      </>
    );
  }
  const filename = summary?.filename ?? id;
  const alt = typeof summary?.alt === "string" ? summary.alt : "";
  const pixels =
    typeof summary?.width === "number" && typeof summary.height === "number"
      ? `${formatDimensions(summary.width, summary.height)} px`
      : null;
  return (
    // The button of the name covers the thumbnail and the text, so that all of it opens the asset.
    <span className="group relative flex min-w-0 flex-1 items-center gap-3">
      <AssetThumb
        url={summary?.thumbnail_url}
        alt={alt === "" ? filename : alt}
        kind={summary?.kind}
        className={size}
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {onEdit === undefined || summary === undefined ? (
          <span className="truncate text-base font-medium text-text" title={filename}>
            {filename}
          </span>
        ) : (
          <button
            type="button"
            aria-label={t("asset.edit", { filename })}
            aria-haspopup="dialog"
            title={filename}
            className="-my-0.5 flex min-h-6 max-w-full min-w-6 items-center self-start text-base font-medium text-text group-hover:underline after:absolute after:inset-0"
            onClick={() => {
              onEdit(false);
            }}
          >
            <span className="truncate">{filename}</span>
          </button>
        )}
        <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 text-xs text-muted">
          {pixels === null ? null : <span className="shrink-0">{pixels}</span>}
          {summary?.kind !== "image" ? null : alt !== "" ? (
            <span className="min-w-0 truncate" title={alt}>
              {alt}
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 font-medium text-warning [&>svg]:size-3.5 [&>svg]:shrink-0">
                <Icon icon={TriangleAlert} name="warning" />
                {t("asset.noAlt", { site: siteName })}
              </span>
              {row || onEdit === undefined ? null : (
                <Button
                  variant="link"
                  className="relative text-xs!"
                  onClick={() => {
                    onEdit(true);
                  }}
                >
                  {t("asset.addAlt")}
                </Button>
              )}
            </>
          )}
        </span>
      </span>
    </span>
  );
}

/**
 * Asset: the chosen assets from the form's reference store, picked through the asset picker or
 * uploaded straight into the root folder. A single field shows "Choose {label}" and "Upload", or a
 * card with the asset, "Replace" and "Remove" (in a menu on a phone); a multiple field lists rows to
 * reorder with a counter, "Upload" and "Add {label}". Writes asset identifiers in list order.
 */
export function AssetField(props: FieldProps) {
  useRenderProbe(props.name, "AssetField");
  const { value, setValue } = useFieldValue(props);
  const control = useControlProps(props);
  const { form } = useFormContext();
  const data = useData();
  const session = useSession();
  useLanguage();
  useFormState(form, (state) => state.refsVersion);
  const options = props.field.options;
  const multiple = options["multiple"] === true;
  const max = typeof options["max"] === "number" ? options["max"] : null;
  const accept = Array.isArray(options["accept"])
    ? (options["accept"] as unknown[]).filter((kind): kind is string => typeof kind === "string")
    : null;
  const label = props.field.label;
  const ids = idsOf(value);
  const current = () => idsOf(form.getValue(props.name));
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [atAlt, setAtAlt] = useState(false);
  const [editUsed, setEditUsed] = useState(false);
  if (editing !== null && !editUsed) setEditUsed(true);
  const wide = useMediaQuery(RAIL);
  const fileInput = useRef<HTMLInputElement>(null);
  const editable = !props.disabled;
  const siteName = siteOf(form.schema, form.site)?.site.name ?? form.site;
  const mayUpload = hasCapability(session, "assets.upload");
  const mayEditAsset = hasCapability(session, "assets.edit");

  const summaryOf = (id: string): AssetSummary | null | undefined => form.refs.assets.get(id);
  const nameOf = (id: string): string => {
    const summary = summaryOf(id);
    if (summary === null) return t("relation.missing");
    return typeof summary?.filename === "string" ? summary.filename : id;
  };

  // The field is found by its stable path when the assets arrive: an upload ends after the render
  // that started it, when an ancestor block may have moved or gone and the field's name holds the
  // indexes of an earlier moment. Assets for a field that is gone are dropped.
  const fieldPath = props.path;
  const take = (assets: readonly { id: string }[]) => {
    if (assets.length === 0) return;
    const name = toFormName(fieldPath, form.values);
    if (name === null) return;
    if (!multiple) {
      form.setValue(name, assets[0]?.id ?? null);
      return;
    }
    const list = idsOf(form.getValue(name));
    const room = max === null ? Infinity : Math.max(0, max - list.length);
    const added = assets
      .map((asset) => asset.id)
      .filter((id) => !list.includes(id))
      .slice(0, room);
    form.setValue(name, [...list, ...added]);
  };
  const emptied = useEmptied(props.id, ids.length === 0);
  const remove = () => {
    emptied();
    setValue(null);
  };

  const { queue, rows: uploads } = useUploadQueue({
    data,
    settings: form.schema.assets ?? null,
    accept,
    onUploaded: (asset: UploadedAsset) => {
      form.addRefs({ assets: { [asset.id]: assetSummaryOf(asset, form.site) } });
      take([asset]);
    },
  });

  const open = () => {
    setPicking(true);
  };
  const describedBy = control["aria-describedby"];
  const invalid = control["aria-invalid"];
  const onBlur = () => {
    control.onBlur();
  };

  const upload =
    editable && mayUpload ? (
      <>
        <Button
          {...(multiple
            ? wide
              ? { size: "sm" as const }
              : { variant: "link" as const, className: "h-control! text-base!" }
            : { className: "h-field" })}
          onClick={() => {
            fileInput.current?.click();
          }}
        >
          <Icon icon={Upload} name="upload" />
          {t("assets.upload")}
        </Button>
        <input
          ref={fileInput}
          type="file"
          multiple={multiple}
          hidden
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            if (files.length > 0) queue.add(files, "");
            event.target.value = "";
          }}
        />
      </>
    ) : null;
  const edit = (id: string) =>
    mayEditAsset && editable
      ? (toAlt: boolean) => {
          setAtAlt(toAlt);
          setEditing(id);
        }
      : undefined;
  const editTitle = (id: string | null | undefined) =>
    id !== null && id !== undefined && summaryOf(id)?.kind === "image"
      ? t("asset.editImage")
      : t("asset.editFile");

  const extras = (
    <>
      {uploads.length > 0 ? <UploadsPanel queue={queue} rows={uploads} /> : null}
      <AssetPicker
        open={picking}
        onClose={() => {
          setPicking(false);
        }}
        title={multiple ? t("relation.add", { label }) : t("relation.choose", { label })}
        site={form.site}
        accept={accept}
        multiple={multiple}
        capacity={multiple && max !== null ? Math.max(0, max - ids.length) : null}
        onPick={(assets) => {
          form.addRefs({
            assets: Object.fromEntries(
              assets.map((asset) => [asset.id, assetSummaryOf(asset, form.site)]),
            ),
          });
          take(assets);
        }}
        finalFocus={() => document.getElementById(props.id)}
      />
      {editUsed ? (
        <Suspense fallback={null}>
          <AssetSlideOver
            asset={editing}
            title={editTitle(editing)}
            startAtAlt={atAlt}
            site={form.site}
            onClose={() => {
              setEditing(null);
            }}
            onSaved={(asset) => {
              form.addRefs({ assets: { [asset.id]: assetSummaryOf(asset, form.site) } });
              form.assetUpdated(asset.id);
            }}
          />
        </Suspense>
      ) : null}
    </>
  );

  if (multiple) {
    return (
      <div className="flex flex-col gap-2">
        <RowList
          id={props.id}
          ids={ids}
          current={current}
          max={max}
          editable={editable}
          labelOf={nameOf}
          addLabel={t("relation.add", { label })}
          describedBy={describedBy}
          extra={upload}
          onAdd={open}
          onBlur={onBlur}
          onChange={setValue}
        >
          {(id) => (
            <AssetText id={id} summary={summaryOf(id)} siteName={siteName} row onEdit={edit(id)} />
          )}
        </RowList>
        {extras}
      </div>
    );
  }

  const id = ids[0];
  return (
    <div className="flex flex-col gap-2">
      {id === undefined ? (
        editable ? (
          <div className="flex gap-2">
            <button
              type="button"
              id={props.id}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              onClick={open}
              onBlur={onBlur}
              className={DASHED}
            >
              <Icon icon={Plus} name="plus" />
              {t("relation.choose", { label })}
            </button>
            {upload}
          </div>
        ) : (
          <p id={props.id} tabIndex={-1} className="text-base text-muted">
            {t("field.noValue")}
          </p>
        )
      ) : (
        <div
          className={clsx(
            "flex min-h-18 items-center gap-3 rounded-md border bg-surface px-2.5 py-2",
            invalid === true ? "border-danger" : "border-border-raised",
          )}
        >
          <AssetText id={id} summary={summaryOf(id)} siteName={siteName} onEdit={edit(id)} />
          {!editable ? null : wide ? (
            <span className="flex shrink-0 items-center gap-1.5">
              <Button
                id={props.id}
                size="sm"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                onClick={open}
                onBlur={onBlur}
              >
                {t("asset.replace")}
              </Button>
              <IconButton
                size="sm"
                label={t("field.removeItem", { label: nameOf(id) })}
                onClick={remove}
              >
                <Icon icon={X} name="x" />
              </IconButton>
            </span>
          ) : (
            <Menu
              triggerId={props.id}
              label={t("field.actionsFor", { label: nameOf(id) })}
              sheetTitle={nameOf(id)}
              triggerClassName="-mr-1.5 inline-flex size-11 shrink-0 items-center justify-center rounded-md text-body data-popup-open:bg-surface-sunken"
              trigger={<Icon icon={Ellipsis} name="ellipsis" />}
              items={[
                ...(!mayEditAsset || typeof summaryOf(id)?.filename !== "string"
                  ? []
                  : [
                      {
                        label: editTitle(id),
                        icon: Pencil,
                        onSelect: () => {
                          edit(id)?.(false);
                        },
                      },
                    ]),
                { label: t("asset.replace"), icon: Images, onSelect: open },
                {
                  label: t("blocks.remove"),
                  icon: Trash2,
                  danger: true,
                  startsGroup: true,
                  onSelect: remove,
                },
              ]}
            />
          )}
        </div>
      )}
      {extras}
    </div>
  );
}
