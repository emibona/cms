import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { ChevronDown, ChevronRight, GripVertical, Plus } from "lucide-react";
import { useId, useState } from "react";
import { useData } from "../data/context";
import { contentTypeOf, siteOf, type SchemaDescription } from "../data/schema";
import { useSessionStore } from "../data/session";
import { SortableItem, useReorderAnnouncements } from "../form/blocks/sortable";
import { t, useLanguage } from "../i18n";
import { RAIL, useMediaQuery } from "../lib/media";
import { Button, buttonClass } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Link } from "../ui/Link";
import { Menu } from "../ui/Menu";
import { StatusBadge, type Status } from "../ui/StatusBadge";
import { useToasts } from "../ui/Toast";
import { runAction } from "./actions";
import { useAdminRouter } from "./adminRouter";

interface Child {
  leaf: string;
  content_type: string;
  title: string;
  status: Status;
  can_reorder: boolean;
}

export interface OwnedChildrenData {
  add: readonly string[];
  items: readonly Child[];
}

function titleOf(child: Child): string {
  return child.title === "" ? t("common.untitled") : child.title;
}

/** Separate leaves with their own drafts. Only their sibling order is shared across sites. */
export function OwnedChildren({
  records: { add, items },
  parent,
  site,
  schema,
}: {
  records: OwnedChildrenData;
  parent: string;
  site: string;
  schema: SchemaDescription;
}) {
  const heading = useId();
  const router = useAdminRouter();
  const data = useData();
  const session = useSessionStore();
  const toasts = useToasts();
  useLanguage();
  const [saving, setSaving] = useState(false);
  const wide = useMediaQuery(RAIL);
  const group = siteOf(schema, site)?.group;
  const sharedOrder =
    group !== undefined && group.sites.length > 1 && items.some((item) => item.can_reorder);
  const ids = items.map((item) => item.leaf);
  const announcements = useReorderAnnouncements(ids, (id) => {
    const item = items.find((child) => child.leaf === id);
    return item === undefined ? "" : titleOf(item);
  });
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const typeLabel = (handle: string) => {
    const type = contentTypeOf(schema, handle);
    return type === null ? handle : type.label;
  };
  const reorder = async ({ active, over }: DragEndEvent) => {
    if (over === null || active.id === over.id) return;
    const leaf = String(active.id);
    const target = String(over.id);
    // Routable siblings may sit between these rows. Use an anchor in the complete tree.
    const position =
      ids.indexOf(leaf) < ids.indexOf(target) ? { after: target } : { before: target };
    setSaving(true);
    try {
      await runAction({
        data,
        session,
        toasts,
        perform: () => data.dispatch("leaf_reorder", { leaf, position }),
        successText: () => t("tree.orderSaved"),
        reload: () => router.reload(["owned_children"]),
      });
    } finally {
      setSaving(false);
    }
  };

  const create = (type: string) => {
    void router.navigate(`/admin/sites/${site}/leaves/new?type=${type}&parent=${parent}`);
  };
  const buttons = add.map((type) => (
    <Button
      key={type}
      className="max-md:w-full"
      onClick={() => {
        create(type);
      }}
    >
      <Icon icon={Plus} name="plus" />
      {t("leaf.create.title", { type: typeLabel(type) })}
    </Button>
  ));

  return (
    <section
      aria-labelledby={heading}
      className="mt-6 flex flex-col gap-3 border-t border-border-default pt-4"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 id={heading} className="mr-auto text-lg font-semibold text-text">
          {t("leaf.children")}
        </h2>
        {wide ? buttons : null}
      </div>
      {sharedOrder ? (
        <p className="text-sm text-muted">{t("leaf.childrenOrder", { group: group.name })}</p>
      ) : null}
      {items.length === 0 ? (
        <p className="text-base text-muted">{t("leaf.childrenEmpty")}</p>
      ) : (
        <DndContext
          sensors={saving ? [] : sensors}
          accessibility={{ announcements }}
          collisionDetection={closestCenter}
          onDragEnd={(event) => void reorder(event)}
        >
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ol
              aria-labelledby={heading}
              aria-busy={saving}
              className="flex flex-col border-t border-border-default"
            >
              {items.map((child) => (
                <SortableItem key={child.leaf} uid={child.leaf} disabled={!child.can_reorder}>
                  {({ nodeRef, style, handle }) => (
                    <li
                      ref={nodeRef}
                      style={style}
                      className="relative flex items-center gap-2 border-b border-border-default bg-surface"
                    >
                      {handle === null ? null : (
                        <button
                          type="button"
                          ref={handle.ref}
                          {...handle.props}
                          aria-label={t("field.reorder", { label: titleOf(child) })}
                          aria-disabled={saving}
                          className="inline-flex h-8 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm text-muted hover:bg-surface-sunken max-md:h-11 max-md:w-7"
                        >
                          <Icon icon={GripVertical} name="grip-vertical" />
                        </button>
                      )}
                      <Link
                        to={`/admin/sites/${site}/leaves/${child.leaf}`}
                        className="flex min-h-[69px] min-w-0 flex-1 items-center gap-3 pr-1 text-body! hover:no-underline!"
                      >
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate text-base font-medium text-text">
                            {titleOf(child)}
                          </span>
                          <span className="truncate text-sm text-muted">
                            {typeLabel(child.content_type)}
                          </span>
                        </span>
                        <StatusBadge status={child.status} />
                        <Icon icon={ChevronRight} name="chevron-right" />
                      </Link>
                    </li>
                  )}
                </SortableItem>
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}
      {wide || add.length === 0 ? null : add.length === 1 ? (
        buttons
      ) : (
        <Menu
          label={t("leaf.childAdd")}
          sheetTitle={t("leaf.childAdd")}
          triggerClassName={buttonClass("secondary", "w-full")}
          trigger={
            <>
              <Icon icon={Plus} name="plus" />
              {t("leaf.childAdd")}
              <Icon icon={ChevronDown} name="chevron-down" />
            </>
          }
          items={add.map((type) => ({
            label: t("leaf.create.title", { type: typeLabel(type) }),
            onSelect: () => {
              create(type);
            },
          }))}
        />
      )}
    </section>
  );
}
