import { clsx } from "clsx";
import {
  Copy,
  Ellipsis,
  FolderInput,
  Folder as FolderIcon,
  FolderPlus,
  ImageOff,
  LayoutGrid,
  List,
  Pencil,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  Upload,
  ChevronDown,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { hasCapability } from "../app/access";
import { ActionBar } from "../app/ActionBar";
import { useAdminRouter } from "../app/adminRouter";
import {
  BulkTrashAssetsDialog,
  DeleteFolderDialog,
  MoveAssetsDialog,
  NewFolderDialog,
  useMoveAssets,
  type SelectedAsset,
} from "../app/AssetDialogs";
import { AssetThumb, fileTypeName } from "../app/AssetThumb";
import { BulkBar, type BulkAction } from "../app/BulkBar";
import { useCurrentSite } from "../app/currentSite";
import { folderLabel } from "../app/folderLabel";
import { FolderMenu } from "../app/FolderMenu";
import {
  ASSET_DRAG_TYPE,
  FolderTree,
  foldersOf,
  hasFiles,
  useDragOut,
  type FolderRow,
} from "../app/FolderTree";
import { ListFilterSheet, type ListFilter, type SortColumn } from "../app/ListFilterSheet";
import { searchOf } from "../app/panelQuery";
import { ScreenHeading } from "../app/ScreenHeading";
import { useUploadQueue } from "../app/uploads";
import { UploadsPanel } from "../app/UploadsPanel";
import type { ViewProps } from "../app/views";
import { useData } from "../data/context";
import type { ReadAssetListInput, ReadAssetListOutput } from "../data/contract.gen";
import { siteOf, useSchema } from "../data/schema";
import { useSession } from "../data/session";
import { formatLimit } from "../form/messages";
import { t } from "../i18n";
import { formatDate, formatDimensions, formatFileSize } from "../i18n/format";
import { RAIL, useMediaQuery } from "../lib/media";
import { PICKER_SEARCH_DEBOUNCE_MS } from "../lib/timing";
import { Button, IconButton } from "../ui/Button";
import { Checkbox } from "../ui/Checkbox";
import { NoMatches } from "../app/NoMatches";
import { EmptyState } from "../ui/EmptyState";
import { Icon } from "../ui/Icon";
import { Link } from "../ui/Link";
import { Menu, RadioMenu, type MenuItem } from "../ui/Menu";
import { Pagination } from "../ui/Pagination";
import { RadioGroup } from "../ui/RadioGroup";
import { SearchInput } from "../ui/SearchInput";
import { Select } from "../ui/Select";
import { SortHeader } from "../ui/SortHeader";
import { Table, Td, Th } from "../ui/Table";
import { useToasts } from "../ui/Toast";

/** Loads when an alt text is first edited here. */
const AssetSlideOver = lazy(() =>
  import("../form/asset/AssetSlideOver").then((module) => ({ default: module.AssetSlideOver })),
);

/** An asset as `asset_list` lists it. */
export type AssetRow = ReadAssetListOutput.AssetView;

const NO_ROWS: ReadAssetListOutput.Root = { items: [], total: 0, page: 1, per_page: 50 };
const NO_SELECTION: ReadonlySet<string> = new Set();
const ALL = "all";
const KINDS = ["image", "document", "video", "other"] as const;

/** The orders of the library: the column, with "-" for the largest, last or newest first. */
const SORTS = ["-created_at", "created_at", "filename", "-filename", "-size", "size"] as const;
type Sort = (typeof SORTS)[number];
const DEFAULT_SORT: Sort = "-created_at";
/** The most images "Save and next" goes through in one go. */
const ALT_QUEUE = 200;

/** On a phone a cell is a part of its row, which is a grid. */
const PHONE_CELL = "max-md:block max-md:h-auto max-md:border-0 max-md:p-0";

function sortText(sort: Sort): string {
  const texts: Record<Sort, string> = {
    "-created_at": t("list.order.newest"),
    created_at: t("list.order.oldest"),
    filename: t("list.order.az"),
    "-filename": t("list.order.za"),
    "-size": t("list.order.largest"),
    size: t("list.order.smallest"),
  };
  return texts[sort];
}

/** The alt text of an asset on a site; "" when it has none there. */
export function altOn(asset: AssetRow, site: string | null): string {
  if (site === null) return "";
  return asset.meta[site]?.alt ?? "";
}

/**
 * Whether files are dragged over the screen itself: the events of a dialog over it bubble to it too,
 * and files dropped there go nowhere.
 */
function takesFiles(event: DragEvent): boolean {
  return hasFiles(event) && event.currentTarget.contains(event.target as Node);
}

/** What a file is, below its name: its size in pixels or its type, and its size in bytes. */
function factsOf(row: AssetRow, dimensions: boolean): string {
  const first =
    dimensions && row.width !== null && row.height !== null
      ? formatDimensions(row.width, row.height)
      : fileTypeName(row.file_type);
  return `${first} · ${formatFileSize(row.size)}`;
}

/** The warning of an image without alt text; with `onEdit` a button that opens its texts. */
function MissingAlt({ row, onEdit }: { row: AssetRow; onEdit: (() => void) | null }) {
  const content = (
    <>
      <Icon icon={TriangleAlert} name="warning" />
      <span className="truncate">{t("assets.missingAlt")}</span>
    </>
  );
  const look =
    "inline-flex min-w-0 max-w-full items-center gap-[5px] text-xs font-medium text-warning [&>svg]:size-3.5 [&>svg]:shrink-0";
  if (onEdit === null) return <span className={look}>{content}</span>;
  return (
    <button
      type="button"
      aria-label={`${t("assets.missingAlt")}, ${row.filename}`}
      onClick={onEdit}
      // Above the link that covers the card. It is 24 px high below a line of 16 px, and its target
      // is larger still.
      className={clsx(
        look,
        "relative z-10 -mb-2 h-6 pb-2 before:absolute before:-inset-x-1 before:-top-2 before:bottom-0 hover:underline",
      )}
    >
      {content}
    </button>
  );
}

/** The view `assets`: the install-wide library with its folders, filters, uploads and bulk bar. */
export default function View({ props }: ViewProps) {
  const router = useAdminRouter();
  const screen = router.useScreen();
  const data = useData();
  const schema = useSchema();
  const session = useSession();
  const toasts = useToasts();
  const moveAssets = useMoveAssets();
  const place = useCurrentSite();
  const phone = !useMediaQuery(RAIL);
  const site = place?.site.handle ?? null;
  const query = screen.query;
  const folder = query["folder"] ?? null;
  const view = query["view"] === "list" ? "list" : "grid";
  const sort = SORTS.find((candidate) => candidate === query["sort"]) ?? DEFAULT_SORT;
  const rows = useMemo(() => (props["rows"] ?? NO_ROWS) as ReadAssetListOutput.Root, [props]);
  const folders = useMemo(() => foldersOf(props["folders"]), [props]);
  const mayUpload = hasCapability(session, "assets.upload");
  const mayEdit = hasCapability(session, "assets.edit");
  const mayDelete = hasCapability(session, "assets.delete");

  const navigate = (next: Record<string, string>) => {
    void router.navigate(`/admin/assets${searchOf(next)}`, { replace: true });
  };
  const setFilter = (name: string, value: string | null) => {
    // The filter keeps its place in the query; an empty one and the page leave it.
    const next = { ...query, [name]: value ?? "" };
    navigate(
      Object.fromEntries(
        Object.entries(next).filter(
          ([key, current]) => key !== "page" && (key !== name || current !== ""),
        ),
      ),
    );
  };
  const openFolder = (path: string | null) => {
    setFilter("folder", path);
  };

  // Search: 250 ms after the last keystroke, from page 1.
  const [text, setText] = useState(query["q"] ?? "");
  const sent = useRef(query["q"] ?? "");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const q = query["q"] ?? "";
    if (q !== sent.current) {
      sent.current = q;
      setText(q);
    }
  }, [query]);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  const onSearch = (value: string) => {
    setText(value);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      sent.current = value.trim();
      setFilter("q", value.trim());
    }, PICKER_SEARCH_DEBOUNCE_MS);
  };

  const filtered = ["q", "type", "missing_alt"].some((name) => (query[name] ?? "") !== "");
  const clearFilters = () => {
    const next: Record<string, string> = {};
    if (folder !== null) next["folder"] = folder;
    if (query["view"] !== undefined) next["view"] = query["view"];
    if (query["sort"] !== undefined) next["sort"] = query["sort"];
    sent.current = "";
    setText("");
    navigate(next);
  };

  // Keep selected identifiers across reloads for files still in the list; clear them when the
  // page, folder or filter in the URL changes.
  const selectionScope = JSON.stringify([
    query["folder"] ?? "",
    query["page"] ?? "",
    query["q"] ?? "",
    query["type"] ?? "",
    query["missing_alt"] ?? "",
  ]);
  const [selection, setSelection] = useState<{
    scope: string;
    rows: ReadAssetListOutput.Root;
    ids: ReadonlySet<string>;
  }>({ scope: selectionScope, rows, ids: NO_SELECTION });
  let selected = selection.ids;
  if (selection.scope !== selectionScope) {
    selected = NO_SELECTION;
    setSelection({ scope: selectionScope, rows, ids: NO_SELECTION });
  } else if (selection.rows !== rows) {
    const present = new Set(rows.items.map((row) => row.id));
    const kept = new Set([...selection.ids].filter((id) => present.has(id)));
    selected = kept.size === 0 ? NO_SELECTION : kept;
    setSelection({ scope: selectionScope, rows, ids: selected });
  }
  const setSelected = (ids: ReadonlySet<string>) => {
    setSelection({ scope: selectionScope, rows, ids });
  };
  const toggleSelected = (id: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    setSelected(next);
  };
  const allSelected = rows.items.length > 0 && rows.items.every((row) => selected.has(row.id));
  const selectAll = () => {
    setSelected(new Set(rows.items.map((row) => row.id)));
  };
  const assetsOf = (ids: ReadonlySet<string>): SelectedAsset[] =>
    rows.items
      .filter((row) => ids.has(row.id))
      .map((row) => ({ id: row.id, filename: row.filename, folder: row.folder }));
  const [dialog, setDialog] = useState<
    | { kind: "move" | "trash"; assets: readonly SelectedAsset[] }
    | { kind: "folder" }
    | { kind: "deleteFolder"; folder: string }
    | null
  >(null);
  const closeDialog = () => {
    setDialog(null);
  };
  const [filtering, setFiltering] = useState(false);

  // The image whose alt text is edited, and the images without one to go on with.
  const [alt, setAlt] = useState<{ asset: string; queue?: readonly string[] } | null>(null);
  const [altUsed, setAltUsed] = useState(false);
  // The filter "Missing alt text" says which site the texts are for, else it is the current one.
  const altSite = (query["missing_alt"] ?? "") === "" ? site : (query["missing_alt"] ?? site);
  const editAlt = (row: AssetRow) => {
    setAltUsed(true);
    setAlt({ asset: row.id });
    const missingOn = altSite;
    if (missingOn === null || altOn(row, missingOn) !== "") return;
    if (!row.editable_meta_sites.includes(missingOn)) return;
    const input: ReadAssetListInput.Root = {
      missing_alt: missingOn,
      type: "image",
      sort,
      per_page: ALT_QUEUE,
    };
    if (folder !== null) input.folder = folder;
    if ((query["q"] ?? "") !== "") input.q = query["q"] ?? "";
    data
      .read("asset_list", input)
      .then((out) => {
        // From the image that was chosen to the end, and then the ones before it.
        const ids = out.items.map((item) => item.id);
        const start = ids.indexOf(row.id);
        const queue = [...ids.slice(start), ...ids.slice(0, start)];
        setAlt((current) => (current?.asset === row.id ? { asset: row.id, queue } : current));
      })
      // Without the queue the text of this image can still be saved.
      .catch(() => undefined);
  };
  const altEditor = (row: AssetRow): (() => void) | null =>
    mayEdit && row.kind === "image" && row.editable_meta_sites.length > 0
      ? () => {
          editAlt(row);
        }
      : null;
  /** The warning is about the current site: it opens the texts for who may write that one. */
  const missingAltEditor = (row: AssetRow) =>
    site !== null && row.editable_meta_sites.includes(site) ? altEditor(row) : null;

  // Uploads go into the folder shown; finished files reload the screen together (uploads.ts).
  const { queue, rows: uploads } = useUploadQueue({
    data,
    settings: schema?.assets ?? null,
  });
  const fileInput = useRef<HTMLInputElement>(null);
  const addFiles = (files: readonly File[], to = folder ?? "") => {
    if (!mayUpload || files.length === 0) return;
    queue.add(files, to);
  };
  // Files that are dragged over the screen go into the folder shown, or the one they are over.
  const [dragging, setDragging] = useState(false);
  const [dropFolder, setDropFolder] = useState<string | null>(null);
  const dragOut = useDragOut();
  const endDrag = () => {
    setDragging(false);
    setDropFolder(null);
  };
  const onDragFiles = (event: DragEvent) => {
    if (!takesFiles(event)) return;
    event.preventDefault();
    if (!dragging) setDragging(true);
  };
  const dropzone = mayUpload
    ? {
        onDragEnter: (event: DragEvent) => {
          dragOut.entered(event);
          onDragFiles(event);
        },
        onDragOver: onDragFiles,
        onDragLeave: (event: DragEvent) => {
          // Out of the window; from one part of the screen to another the drag goes on.
          if (dragOut.isOut(event)) endDrag();
        },
        onDrop: (event: DragEvent) => {
          if (!takesFiles(event)) return;
          // A folder of the tree took them already.
          if (!event.isDefaultPrevented()) addFiles([...event.dataTransfer.files]);
          event.preventDefault();
          endDrag();
        },
      }
    : {};

  const moveDropped = (target: string, ids: readonly string[]) => {
    const moving = assetsOf(new Set(ids)).filter((asset) => asset.folder !== target);
    if (mayEdit && moving.length > 0) void moveAssets(moving, target);
  };

  // "Delete folder" needs `assets.upload` (assets.md TC-ASSETS-07): without it, no folder menu.
  const folderActions = mayUpload
    ? (row: FolderRow): readonly MenuItem[] => {
        const empty = row.asset_count === 0 && row.folder_count === 0;
        return [
          {
            label: t("assets.deleteFolder"),
            icon: Trash2,
            danger: true,
            disabled: !empty,
            ...(empty ? {} : { description: t("assets.folderNotEmpty") }),
            onSelect: () => {
              setDialog({ kind: "deleteFolder", folder: row.path });
            },
          },
        ];
      }
    : undefined;

  const copyUrl = async (row: AssetRow) => {
    try {
      await navigator.clipboard.writeText(row.url);
      toasts.success(t("asset.urlCopied"));
    } catch {
      toasts.error(t("error.actionFailed"));
    }
  };
  const fileMenu = (row: AssetRow, className: string) => {
    const edit = altEditor(row);
    const asset = { id: row.id, filename: row.filename, folder: row.folder };
    return (
      <Menu
        label={t("assets.folderActions", { folder: row.filename })}
        sheetTitle={row.filename}
        trigger={<Icon icon={Ellipsis} name="ellipsis" />}
        triggerClassName={clsx(
          "z-10 inline-flex size-7 shrink-0 items-center justify-center rounded-md text-body before:absolute hover:bg-surface-sunken data-popup-open:bg-surface-sunken max-md:size-8 max-md:before:-inset-1.5",
          className,
        )}
        items={[
          ...(edit === null ? [] : [{ label: t("asset.alt.title"), icon: Pencil, onSelect: edit }]),
          {
            label: t("asset.copyUrl"),
            icon: Copy,
            onSelect: () => {
              void copyUrl(row);
            },
          },
          ...(mayEdit
            ? [
                {
                  label: t("assets.moveTo"),
                  icon: FolderInput,
                  onSelect: () => {
                    setDialog({ kind: "move", assets: [asset] });
                  },
                },
              ]
            : []),
          ...(mayDelete
            ? [
                {
                  label: t("leaf.delete"),
                  icon: Trash2,
                  danger: true,
                  startsGroup: true,
                  onSelect: () => {
                    setDialog({ kind: "trash", assets: [asset] });
                  },
                },
              ]
            : []),
        ]}
      />
    );
  };

  // A folder shows its subfolders while no filter narrows its files; "All assets" shows every file.
  const subfolders =
    filtered || folder === null
      ? []
      : folders.filter((row) => row.parent.toLowerCase() === folder.toLowerCase());
  const empty = rows.total === 0 && subfolders.length === 0 && !filtered;
  const siteName = place?.site.name ?? "";
  const listFilters: ListFilter[] = [
    {
      name: "type",
      label: t("assets.type"),
      value: query["type"] !== undefined && query["type"] !== "" ? query["type"] : ALL,
      options: [
        { value: ALL, label: t("assets.kind.all") },
        ...KINDS.map((kind) => ({ value: kind, label: t(`assets.kind.${kind}`) })),
      ],
    },
    {
      name: "missing_alt",
      label: t("assets.missingAlt"),
      value:
        query["missing_alt"] !== undefined && query["missing_alt"] !== ""
          ? query["missing_alt"]
          : ALL,
      options: [
        { value: ALL, label: t("assets.off") },
        ...(session?.access.sites ?? []).flatMap((entry) => {
          const at = schema === null ? null : siteOf(schema, entry.site);
          return at === null
            ? []
            : [{ value: entry.site, label: `${at.group.name} – ${at.site.name}` }];
        }),
      ],
    },
  ];
  const activeFilters = listFilters.filter((filter) => filter.value !== ALL).length;
  const setSort = (next: string) => {
    setFilter("sort", next === DEFAULT_SORT ? null : next);
  };
  const sortColumns: SortColumn[] = [
    { value: "created_at", label: t("assets.col.uploaded"), kind: "date" },
    { value: "filename", label: t("assets.col.filename"), kind: "text" },
    { value: "size", label: t("assets.col.size"), kind: "size" },
  ];
  const sortColumn = sort.replace(/^-/, "");
  const descending = sort.startsWith("-");
  const sortHeader = (column: SortColumn, className?: string) => (
    <SortHeader
      label={column.label}
      direction={sortColumn !== column.value ? null : descending ? "descending" : "ascending"}
      className={className}
      onSort={() => {
        // First the order people look for: A to Z, and the newest or the largest first.
        const first = column.kind === "text" ? column.value : `-${column.value}`;
        const other = column.kind === "text" ? `-${column.value}` : column.value;
        setSort(sort === first ? other : first);
      }}
    />
  );

  const pages = Math.max(1, Math.ceil(rows.total / Math.max(1, rows.per_page)));
  const from = rows.total === 0 ? 0 : (rows.page - 1) * rows.per_page + 1;
  const to = from === 0 ? 0 : from + rows.items.length - 1;
  const goToPage = (page: number) => {
    const next = { ...query };
    if (page <= 1) delete next["page"];
    else next["page"] = String(page);
    navigate(next);
  };

  const missingAlt = (row: AssetRow) => row.kind === "image" && altOn(row, site) === "";
  const dragStart = (event: DragEvent, row: AssetRow) => {
    if (!mayEdit) return;
    const ids = selected.has(row.id) ? [...selected] : [row.id];
    event.dataTransfer.setData(ASSET_DRAG_TYPE, ids.join(","));
    event.dataTransfer.effectAllowed = "move";
  };

  const uploadButton = mayUpload ? (
    <Button
      variant="primary"
      onClick={() => {
        fileInput.current?.click();
      }}
    >
      <Icon icon={Upload} name="upload" />
      {t("assets.upload")}
    </Button>
  ) : null;
  const openNewFolder = () => {
    setDialog({ kind: "folder" });
  };
  const bulkActions: BulkAction[] = [
    ...(mayEdit
      ? [
          {
            label: t("assets.moveTo"),
            icon: FolderInput,
            onSelect: () => {
              setDialog({ kind: "move", assets: assetsOf(selected) });
            },
          },
        ]
      : []),
    ...(mayDelete
      ? [
          {
            label: t("leaf.delete"),
            icon: Trash2,
            danger: true,
            onSelect: () => {
              setDialog({ kind: "trash", assets: assetsOf(selected) });
            },
          },
        ]
      : []),
  ];
  const bulkBar =
    selected.size === 0 ? null : (
      <BulkBar
        count={selected.size}
        allSelected={allSelected}
        actions={bulkActions}
        checkbox={view === "grid"}
        onSelectAll={selectAll}
        onClear={() => {
          setSelected(NO_SELECTION);
        }}
      />
    );
  const selectBox = (row: AssetRow) => (
    <Checkbox
      label={t("list.selectRow", { title: row.filename })}
      checked={selected.has(row.id)}
      onCheckedChange={(checked) => {
        toggleSelected(row.id, checked);
      }}
    />
  );
  const thumb = (row: AssetRow, className: string, badge = false) => (
    <AssetThumb
      url={row.thumbnail_url}
      alt={altOn(row, site) === "" ? row.filename : altOn(row, site)}
      kind={row.kind}
      className={className}
      {...(badge ? { badge: fileTypeName(row.file_type) } : {})}
    />
  );
  const folderName = folder === null ? t("assets.allAssets") : (folder.split("/").at(-1) ?? folder);
  const showTree = !phone && (view === "grid" || empty);

  const grid = (
    <ul
      aria-label={t("nav.assets")}
      className="grid grid-cols-2 gap-x-4 gap-y-5.25 lg:grid-cols-3 2xl:grid-cols-4 max-md:gap-x-3.5 max-md:gap-y-5"
    >
      {rows.items.map((row) => (
        <li
          key={row.id}
          draggable={mayEdit}
          onDragStart={(event) => {
            dragStart(event, row);
          }}
          className={clsx(
            "relative flex min-w-0 flex-col",
            selected.has(row.id) && "outline-2 outline-offset-[5px] outline-accent",
          )}
        >
          {thumb(row, "h-35 w-full max-md:h-27.25", true)}
          <span className="absolute top-2.25 left-2.25 z-10 flex size-[21px] items-center justify-center rounded-md bg-surface max-md:[&>*]:relative max-md:[&>*]:after:absolute max-md:[&>*]:after:-inset-3">
            {selectBox(row)}
          </span>
          <span className="flex items-center pt-2">
            {/* The link covers the card, so that its picture opens the file too. */}
            <Link
              to={`/admin/assets/${row.id}`}
              title={row.filename}
              className="min-w-0 flex-1 truncate text-base font-medium text-text! after:absolute after:inset-0 max-md:text-sm"
            >
              {row.filename}
            </Link>
            {fileMenu(row, "relative -my-1 -mr-1.5")}
          </span>
          <span className="flex min-w-0 pt-0.5 text-xs text-muted">
            {missingAlt(row) ? (
              <MissingAlt row={row} onEdit={missingAltEditor(row)} />
            ) : (
              <span className="truncate">{factsOf(row, true)}</span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );

  const table = (
    <Table caption={t("nav.assets")} layout="list">
      <thead className="max-md:hidden">
        <tr>
          <Th className="w-10">
            <Checkbox
              label={t("list.selectAll")}
              checked={allSelected}
              indeterminate={selected.size > 0 && !allSelected}
              onCheckedChange={(checked) => {
                if (checked) selectAll();
                else setSelected(NO_SELECTION);
              }}
            />
          </Th>
          <Th>{t("assets.col.preview")}</Th>
          {sortHeader(sortColumns[1] as SortColumn)}
          <Th className="max-xl:hidden">{t("assets.col.folder")}</Th>
          <Th>{t("assets.col.type")}</Th>
          {sortHeader(sortColumns[2] as SortColumn)}
          <Th className="max-[85rem]:hidden">{t("assets.col.dimensions")}</Th>
          <Th>{t("assets.altColumn", { site: siteName })}</Th>
          {sortHeader(sortColumns[0] as SortColumn, "max-lg:hidden")}
          <Th>
            <span className="sr-only">{t("list.actions")}</span>
          </Th>
        </tr>
      </thead>
      <tbody role="rowgroup" className="max-md:block">
        {rows.items.map((row) => {
          const altText = altOn(row, site);
          return (
            <tr
              key={row.id}
              role="row"
              className={clsx(
                "md:h-16.75 max-md:relative max-md:grid max-md:grid-cols-[63px_minmax(0,1fr)_auto_auto] max-md:items-center max-md:gap-x-3 max-md:border-b max-md:border-border-default max-md:py-3.5",
                selected.has(row.id) && "bg-accent-subtle",
              )}
            >
              <Td
                role="cell"
                className={clsx(
                  PHONE_CELL,
                  "max-md:z-10 max-md:order-3 max-md:[&>*]:relative max-md:[&>*]:after:absolute max-md:[&>*]:after:-inset-3",
                )}
              >
                {selectBox(row)}
              </Td>
              <Td role="cell" className={PHONE_CELL}>
                {thumb(row, "h-9.5 w-13.5 rounded-sm max-md:h-12 max-md:w-[63px]")}
              </Td>
              {/* The name takes the room that the other columns leave. */}
              <Td role="cell" className={clsx(PHONE_CELL, "w-full max-w-0 max-md:max-w-none")}>
                <Link
                  to={`/admin/assets/${row.id}`}
                  title={row.filename}
                  className="block truncate font-medium max-md:text-md max-md:after:absolute max-md:after:inset-0"
                >
                  {row.filename}
                </Link>
                <span className="flex min-w-0 pt-1 text-sm text-muted md:hidden">
                  {missingAlt(row) ? (
                    <MissingAlt row={row} onEdit={missingAltEditor(row)} />
                  ) : (
                    factsOf(row, false)
                  )}
                </span>
              </Td>
              <Td
                role="cell"
                className="max-w-40 truncate text-sm text-muted max-xl:hidden"
                title={folderLabel(row.folder)}
              >
                {folderLabel(row.folder)}
              </Td>
              <Td role="cell" className="text-sm whitespace-nowrap text-muted max-md:hidden">
                {fileTypeName(row.file_type)}
              </Td>
              <Td role="cell" className="text-sm whitespace-nowrap text-muted max-md:hidden">
                {formatFileSize(row.size)}
              </Td>
              <Td role="cell" className="text-sm whitespace-nowrap text-muted max-[85rem]:hidden">
                {row.width === null || row.height === null
                  ? t("common.dash")
                  : formatDimensions(row.width, row.height)}
              </Td>
              <Td role="cell" className="text-sm text-muted max-md:hidden">
                <span className="flex w-51.5 max-xl:w-40">
                  {missingAlt(row) ? (
                    <MissingAlt row={row} onEdit={missingAltEditor(row)} />
                  ) : (
                    <span className="truncate" title={altText}>
                      {altText === "" ? t("common.dash") : altText}
                    </span>
                  )}
                </span>
              </Td>
              <Td role="cell" className="text-sm whitespace-nowrap text-muted max-lg:hidden">
                {formatDate(row.created_at)}
              </Td>
              <Td role="cell" className={clsx(PHONE_CELL, "max-md:order-4")}>
                {fileMenu(row, "relative max-md:-mr-1.5")}
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );

  return (
    <section className="flex flex-col" {...dropzone}>
      <ActionBar className="justify-between">
        <ScreenHeading title={t("nav.assets")} />
        {mayUpload ? (
          <div className="flex items-center gap-2">
            {phone && !empty ? (
              <IconButton variant="secondary" label={t("assets.newFolder")} onClick={openNewFolder}>
                <Icon icon={FolderPlus} name="folder-plus" />
              </IconButton>
            ) : (
              <Button onClick={openNewFolder}>
                <Icon icon={FolderPlus} name="folder-plus" />
                {t("assets.newFolder")}
              </Button>
            )}
            {/* An empty folder has the button in its middle. */}
            {empty ? null : uploadButton}
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(event) => {
                addFiles([...(event.target.files ?? [])]);
                event.target.value = "";
              }}
            />
          </div>
        ) : null}
      </ActionBar>

      <div className="-mx-gutter -mb-gutter flex min-h-[calc(100dvh-var(--spacing-header)-var(--spacing-bar))]">
        {showTree ? (
          <aside
            className={clsx(
              "w-51.5 shrink-0 border-r border-border-default bg-surface",
              // Dragged files can be dropped on a folder: the tree stays above the veil.
              dragging && "relative z-50",
            )}
          >
            <div className="sticky top-header max-h-[calc(100dvh-var(--spacing-header))] overflow-y-auto px-3 py-4">
              <p aria-hidden="true" className="px-2.5 pb-[7px] text-sm font-medium text-muted">
                {t("assets.folders")}
              </p>
              <FolderTree
                folders={folders}
                selected={folder}
                onSelect={openFolder}
                actions={folderActions}
                onDropAssets={mayEdit ? moveDropped : undefined}
                onDropFiles={
                  mayUpload
                    ? (target, files) => {
                        addFiles(files, target);
                      }
                    : undefined
                }
                onDropTarget={setDropFolder}
              />
            </div>
          </aside>
        ) : null}

        <div
          className={clsx(
            "flex min-w-0 flex-1 flex-col pb-5",
            showTree ? "px-gutter xl:px-7" : "px-gutter",
          )}
        >
          {empty && !phone ? null : (
            <div className="flex flex-wrap items-center gap-2.5 py-5 max-md:gap-y-2.25 max-md:pt-3 max-md:pb-3.5">
              {showTree ? null : (
                <span className="flex min-w-0 max-md:flex-1">
                  <FolderMenu
                    folders={folders}
                    selected={folder}
                    onSelect={openFolder}
                    actions={folderActions}
                    field={!phone}
                    onNewFolder={mayUpload ? openNewFolder : undefined}
                  />
                </span>
              )}
              {empty ? null : (
                <>
                  <span className="flex max-w-66.75 min-w-44 flex-1 max-md:order-3 max-md:max-w-none max-md:basis-[calc(100%-3.5rem)]">
                    <SearchInput
                      wide
                      label={t("assets.search")}
                      value={text}
                      onChange={(event) => {
                        onSearch(event.target.value);
                      }}
                    />
                  </span>
                  {phone ? (
                    <IconButton
                      variant="secondary"
                      label={
                        activeFilters === 0
                          ? t("list.filterAndSort")
                          : t("list.filterAndSortActive", { n: activeFilters })
                      }
                      className="relative order-4"
                      onClick={() => {
                        setFiltering(true);
                      }}
                    >
                      <Icon icon={SlidersHorizontal} name="sliders-horizontal" />
                      {activeFilters === 0 ? null : (
                        <span
                          aria-hidden="true"
                          className="absolute -top-1 -right-1 size-3 rounded-full border-2 border-surface bg-accent"
                        />
                      )}
                    </IconButton>
                  ) : (
                    listFilters.map((filter) => (
                      <Select
                        key={filter.name}
                        hideLabel
                        narrow
                        label={filter.label}
                        value={filter.value}
                        options={filter.options}
                        // "Off" would not say what is off.
                        {...(filter.name === "missing_alt"
                          ? {
                              icon: ImageOff,
                              valueText: filter.value === ALL ? filter.label : undefined,
                            }
                          : {})}
                        onValueChange={(value) => {
                          setFilter(filter.name, value === ALL ? null : value);
                        }}
                      />
                    ))
                  )}
                  <span className="ml-auto flex max-md:order-2">
                    <RadioGroup
                      variant="segmented"
                      label={t("assets.view")}
                      value={view}
                      options={[
                        { value: "grid", label: t("assets.grid"), icon: LayoutGrid },
                        { value: "list", label: t("assets.list"), icon: List },
                      ]}
                      onValueChange={(value) => {
                        const next = { ...query };
                        if (value === "grid") delete next["view"];
                        else next["view"] = value;
                        navigate(next);
                      }}
                    />
                  </span>
                </>
              )}
            </div>
          )}

          <div role="status" className="sr-only">
            {selected.size > 0 ? t("list.selected", { n: selected.size }) : ""}
          </div>

          {empty ? (
            <EmptyState
              motion="folder"
              heading={t("assets.empty")}
              text={
                !mayUpload
                  ? null
                  : folder === null
                    ? t("assets.emptyLibrary")
                    : t(phone ? "assets.emptyPhone" : "assets.emptyText", { folder: folderName })
              }
            >
              {mayUpload ? uploadButton : null}
            </EmptyState>
          ) : rows.total === 0 && filtered ? (
            <NoMatches heading={t("assets.filteredEmpty")} onClear={clearFilters} />
          ) : (
            <>
              {view === "list" || phone ? null : (
                <div className="flex items-center gap-3 pb-4">
                  <h2 className="min-w-0 truncate text-lg font-semibold text-text">{folderName}</h2>
                  <span className="ml-auto shrink-0 text-sm text-muted">
                    {t("assets.files", { n: rows.total })}
                  </span>
                  <span className="flex border-l border-border-default pl-1">
                    <RadioMenu
                      label={`${t("list.sortBy")}: ${sortText(sort)}`}
                      trigger={
                        <>
                          {sortText(sort)}
                          <Icon icon={ChevronDown} name="chevron-down" />
                        </>
                      }
                      triggerClassName="-mr-2 inline-flex h-7 items-center gap-1 rounded-md px-3 text-sm font-medium text-body hover:bg-surface-sunken data-popup-open:bg-surface-sunken [&>svg]:size-3.5 [&>svg]:text-muted"
                      groups={sortColumns.map((column) => ({
                        label: column.label,
                        items: SORTS.filter(
                          (candidate) => candidate.replace(/^-/, "") === column.value,
                        ).map((value) => ({ value, label: sortText(value) })),
                      }))}
                      value={sort}
                      onValueChange={setSort}
                    />
                  </span>
                </div>
              )}
              {view === "grid" ? (
                <>
                  {subfolders.length === 0 ? null : (
                    <ul aria-label={t("assets.subfolders")} className="flex flex-wrap gap-2 pb-4">
                      {subfolders.map((row) => (
                        <li key={row.path} className="min-w-0">
                          <Link
                            to={`/admin/assets${searchOf({ ...query, folder: row.path, page: "" })}`}
                            className="flex h-control items-center gap-[9px] rounded-md border border-border-default bg-surface px-3 text-base text-text! hover:bg-surface-sunken hover:no-underline!"
                          >
                            <span className="text-muted">
                              <Icon icon={FolderIcon} name="folder" />
                            </span>
                            <span className="truncate">{row.name}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  {bulkBar === null ? null : <div className="pt-4">{bulkBar}</div>}
                  {rows.items.length === 0 ? null : grid}
                </>
              ) : (
                <>
                  {bulkBar === null ? null : <div className="pt-4">{bulkBar}</div>}
                  <div className="pt-4">{table}</div>
                </>
              )}

              {view === "grid" && !phone && pages === 1 ? null : (
                <div className={clsx("pt-4", view === "grid" && "mt-auto")}>
                  <Pagination
                    label={t("list.pagination")}
                    previousLabel={t("list.previousPage")}
                    nextLabel={t("list.nextPage")}
                    rangeText={t("list.range", { from, to, total: rows.total })}
                    pageText={t("list.pageOf", { page: rows.page, pages })}
                    hasPrevious={rows.page > 1}
                    hasNext={rows.page < pages}
                    onPrevious={() => {
                      goToPage(rows.page - 1);
                    }}
                    onNext={() => {
                      goToPage(rows.page + 1);
                    }}
                  />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {dragging ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-overlay p-gutter">
          <div
            data-testid="asset-dropzone"
            className="pointer-events-none flex h-50 w-full max-w-133 flex-col items-center justify-center gap-3 bg-surface-raised text-center text-text shadow-overlay outline-1 -outline-offset-10 outline-accent outline-dashed"
          >
            <span className="text-accent [&>svg]:size-[25px]">
              <Icon icon={Upload} name="upload" />
            </span>
            <p className="px-6 text-md font-medium">
              {t("assets.drop", { folder: folderLabel(dropFolder ?? folder ?? "") })}
            </p>
            {schema?.assets === undefined ? null : (
              <p className="text-sm text-muted">
                {t("assets.dropLimit", { max: formatLimit(schema.assets.max_upload_bytes) })}
              </p>
            )}
          </div>
        </div>
      ) : null}

      <UploadsPanel queue={queue} rows={uploads} floating />

      {phone && filtering ? (
        <ListFilterSheet
          filters={listFilters}
          columns={sortColumns}
          sort={{ column: sortColumn, descending }}
          onClose={() => {
            setFiltering(false);
          }}
          {...(filtered
            ? {
                onClear: () => {
                  setFiltering(false);
                  clearFilters();
                },
              }
            : {})}
          onApply={(values, order) => {
            setFiltering(false);
            const next: Record<string, string> = { ...query, page: "" };
            for (const [name, value] of Object.entries(values)) {
              next[name] = value === ALL ? "" : value;
            }
            const ordered = `${order.descending ? "-" : ""}${order.column}`;
            next["sort"] = ordered === DEFAULT_SORT ? "" : ordered;
            // What filters nothing leaves the query.
            navigate(Object.fromEntries(Object.entries(next).filter(([, value]) => value !== "")));
          }}
        />
      ) : null}
      {altUsed ? (
        <Suspense fallback={null}>
          <AssetSlideOver
            asset={alt?.asset ?? null}
            title={t("asset.alt.title")}
            altOnly
            site={altSite ?? undefined}
            queue={alt?.queue}
            onNext={(asset) => {
              setAlt((current) => (current === null ? null : { ...current, asset }));
            }}
            onClose={() => {
              setAlt(null);
            }}
          />
        </Suspense>
      ) : null}
      <NewFolderDialog
        open={dialog?.kind === "folder"}
        parent={folder ?? ""}
        onClose={closeDialog}
        onCreated={(path) => {
          closeDialog();
          openFolder(path);
        }}
      />
      {dialog?.kind === "deleteFolder" ? (
        <DeleteFolderDialog
          folder={dialog.folder}
          onClose={closeDialog}
          onDeleted={() => {
            const open = folder?.toLowerCase();
            const gone = dialog.folder.toLowerCase();
            closeDialog();
            if (open !== undefined && (open === gone || open.startsWith(`${gone}/`))) {
              openFolder(null);
            }
          }}
        />
      ) : null}
      {dialog?.kind === "move" ? (
        <MoveAssetsDialog
          open
          assets={dialog.assets}
          folders={folders}
          onClose={closeDialog}
          onMoved={() => {
            closeDialog();
            setSelected(NO_SELECTION);
          }}
        />
      ) : null}
      {dialog?.kind === "trash" ? (
        <BulkTrashAssetsDialog
          open
          assets={dialog.assets}
          onClose={closeDialog}
          onDone={() => {
            closeDialog();
            setSelected(NO_SELECTION);
          }}
        />
      ) : null}
    </section>
  );
}
