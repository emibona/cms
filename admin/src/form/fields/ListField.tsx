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
import { ArrowDown, ArrowUp, Copy, Trash2 } from "lucide-react";
import { useContext, useEffect, useRef, useState } from "react";
import { groupOf, type GroupDescription, stringOption } from "../../data/schema";
import { t, useLanguage } from "../../i18n";
import { equal } from "../../lib/equal";
import { focusWhenPresent } from "../../lib/focus";
import { RAIL, useMediaQuery } from "../../lib/media";
import type { MenuItem } from "../../ui/Menu";
import { cloneWithNewUids, insertAt, moveTo, newItem, removeByUid } from "../blocks/ops";
import { ItemCard } from "../blocks/ItemCard";
import { AddItemButton, InsideItemContext, ItemListHeader, ToggleAll } from "../blocks/ItemList";
import { AddRowButton, ItemTable, scrollsInDrag, TableRow, withinRows } from "../blocks/ItemTable";
import { SortableItem, useReorderAnnouncements } from "../blocks/sortable";
import { takeExpand, useExpandOnReveal } from "../blocks/reveal";
import { itemSummary } from "../blocks/summary";
import {
  controlId,
  Field,
  useControlProps,
  useFieldValue,
  useFormContext,
  useRenderProbe,
} from "../Field";
import { FieldGrid } from "../FieldGrid";
import { childPath, formatFieldPath } from "../paths";
import type { FieldProps } from "../registry";
import type { FieldPath, StoredItem } from "../types";

/** Up to this many items a list starts expanded. */
const EXPANDED_UP_TO = 10;

/** The collapse entries that expand the items `uids`. */
function expanded(uids: readonly string[]): Record<string, boolean> {
  return Object.fromEntries(uids.map((uid) => [uid, false] as const));
}

function itemsOf(value: unknown): StoredItem[] {
  return Array.isArray(value)
    ? (value as unknown[]).filter(
        (item): item is StoredItem =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as StoredItem)["_uid"] === "string",
      )
    : [];
}

/**
 * List of structs: each item a collapsible card with the group's fields, a summary, a drag handle,
 * an actions menu, and "Add {label}" below; the count against the maximum. Writes the items in list
 * order; new and duplicated items get new `_uid`s. A list declared `table` shows its items as the
 * rows of a table instead, always open; a phone has no room for one and shows them as cards, the
 * first of them open.
 */
export function ListField(props: FieldProps) {
  useRenderProbe(props.name, "ListField");
  const { value, setValue } = useFieldValue(props);
  const control = useControlProps(props);
  const { form, idPrefix } = useFormContext();
  useLanguage();
  const group: GroupDescription | null = groupOf(form.schema, stringOption(props.field, "group"));
  const items = itemsOf(value);
  // The items as they are when a control acts: a second click may come before the next render.
  const current = () => itemsOf(form.getValue(props.name));
  const label = group === null ? "" : group.label;
  const max = typeof props.field.options["max"] === "number" ? props.field.options["max"] : null;
  const atMax = max !== null && items.length >= max;
  // A failed save or publish expands the items with problems; a summary link expands the item on
  // its path (UX 5.9), as in a blocks field.
  const revealKey = `${idPrefix ?? ""}${formatFieldPath(props.path)}`;
  const uids = () => current().map((item) => item["_uid"]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() =>
    expanded(takeExpand(form, revealKey, props.path, uids())),
  );
  useExpandOnReveal(form, revealKey, props.path, uids, (list) => {
    setCollapsed((previous) => ({ ...previous, ...expanded(list) }));
  });
  const focusItem = useRef<string | null>(null);
  const editable = !props.disabled;
  const declared = props.field.options["table"] === true;
  const table = useMediaQuery(RAIL) && declared;

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const announcements = useReorderAnnouncements(
    items.map((item) => item["_uid"]),
    () => label,
  );

  const firstFieldId = (path: FieldPath): string | null => {
    const first = group?.fields[0];
    return first === undefined
      ? null
      : controlId(childPath(path, { field: first.handle }), idPrefix ?? "");
  };

  // A new item's first field takes focus once it is rendered.
  useEffect(() => {
    const uid = focusItem.current;
    if (uid === null) return;
    const id = firstFieldId(childPath(props.path, { uid }));
    const element = id === null ? null : document.getElementById(id);
    if (element === null) return;
    focusItem.current = null;
    element.focus();
  });

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (over === null || active.id === over.id) return;
    const list = current();
    const to = list.findIndex((item) => item["_uid"] === over.id);
    setValue(moveTo(list, String(active.id), to));
  };

  const add = () => {
    const list = current();
    if (group === null || (max !== null && list.length >= max)) return;
    const item = newItem(group);
    setValue([...list, item]);
    setCollapsed((previous) => ({ ...previous, [item["_uid"]]: false }));
    focusItem.current = item["_uid"];
  };

  // Removing an item takes its menu button away, so focus goes to the next item's handle, else to
  // "Add"; the closing menu then leaves it there.
  const ownFocus = useRef(false);
  const menuFinalFocus = () => {
    const own = ownFocus.current;
    ownFocus.current = false;
    return !own;
  };
  const addId = `${props.id}-add`;
  const handleIdOf = (uid: string) =>
    `${controlId(childPath(props.path, { uid }), idPrefix ?? "")}-handle`;
  const remove = (uid: string) => {
    const { list, index } = removeByUid(current(), uid);
    setValue(list);
    const next = list[index] ?? list[index - 1];
    ownFocus.current = true;
    focusWhenPresent(next === undefined ? addId : handleIdOf(next["_uid"]));
  };

  const inside = useContext(InsideItemContext);
  const isCollapsed = (uid: string) =>
    collapsed[uid] ?? (declared ? uid !== items[0]?.["_uid"] : items.length > EXPANDED_UP_TO);
  const maxId = `${props.id}-max`;
  const AddButton = table ? AddRowButton : AddItemButton;
  const addControl =
    editable && group !== null ? (
      <AddButton
        id={addId}
        aria-disabled={atMax ? true : undefined}
        aria-describedby={atMax ? maxId : undefined}
        onClick={add}
        // Focus stays in the field being edited until the new item takes it: a problem the field
        // shows when it loses focus would otherwise move this button under the pointer.
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onBlur={() => {
          control.onBlur();
        }}
      >
        {t("blocks.addType", { label })}
      </AddButton>
    ) : null;

  // Enter goes down a column, as in a spreadsheet. From the last row it adds one, unless that row
  // was not filled in yet.
  const enter = (uid: string, column: string) => {
    const list = current();
    const index = list.findIndex((item) => item["_uid"] === uid);
    const below = list[index + 1];
    if (below !== undefined) {
      const path = childPath(childPath(props.path, { uid: below["_uid"] }), { field: column });
      const input = document.getElementById(controlId(path, idPrefix ?? ""));
      input?.focus();
      if (input instanceof HTMLInputElement) input.select();
      return;
    }
    const item = list[index];
    if (item === undefined || group === null) return;
    if (!equal({ ...item, _uid: "" }, { ...newItem(group), _uid: "" })) add();
  };
  const caption = props.field.label;
  const rows = items.map((item, index) => {
    const path = childPath(props.path, { uid: item["_uid"] });
    const folded = isCollapsed(item["_uid"]);
    const actions: MenuItem[] = editable
      ? [
          {
            label: t("blocks.moveUp"),
            icon: ArrowUp,
            disabled: index === 0,
            onSelect: () => {
              setValue(moveTo(current(), item["_uid"], index - 1));
            },
          },
          {
            label: t("blocks.moveDown"),
            icon: ArrowDown,
            disabled: index === items.length - 1,
            onSelect: () => {
              setValue(moveTo(current(), item["_uid"], index + 1));
            },
          },
          {
            label: t("blocks.duplicate"),
            icon: Copy,
            startsGroup: true,
            ...(atMax ? { disabled: true, description: t("blocks.max", { max }) } : {}),
            onSelect: () => {
              const copy = cloneWithNewUids(item);
              setValue(insertAt(current(), copy, index + 1));
            },
          },
          {
            label: t("blocks.remove"),
            icon: Trash2,
            danger: true,
            startsGroup: true,
            onSelect: () => {
              remove(item["_uid"]);
            },
          },
        ]
      : [];
    return (
      <SortableItem key={item["_uid"]} uid={item["_uid"]} disabled={!editable}>
        {({ nodeRef, style, handle, dragging }) =>
          table && group !== null ? (
            <TableRow
              id={props.id}
              group={group}
              name={`${props.name}[${String(index)}]`}
              path={path}
              row={index + 1}
              editable={editable}
              actions={actions}
              handle={handle}
              nodeRef={nodeRef}
              style={style}
              dragging={dragging}
              handleId={handleIdOf(item["_uid"])}
              menuFinalFocus={menuFinalFocus}
              onEnter={(column) => {
                enter(item["_uid"], column);
              }}
            />
          ) : (
            <ItemCard
              label={declared ? t("table.rowNumber", { n: index + 1 }) : label}
              summary={group === null ? "" : itemSummary(item, group)}
              path={path}
              collapsed={folded}
              onToggle={() => {
                setCollapsed((previous) => ({ ...previous, [item["_uid"]]: !folded }));
              }}
              actions={actions}
              handle={handle}
              nodeRef={nodeRef}
              style={style}
              handleId={handleIdOf(item["_uid"])}
              menuFinalFocus={menuFinalFocus}
            >
              <FieldGrid fields={group?.fields ?? []}>
                {(field) => (
                  <Field
                    field={field}
                    name={`${props.name}[${String(index)}].${field.handle}`}
                    path={childPath(path, { field: field.handle })}
                  />
                )}
              </FieldGrid>
            </ItemCard>
          )
        }
      </SortableItem>
    );
  });
  return (
    <div id={props.id} tabIndex={-1} className="flex flex-col gap-3">
      <ItemListHeader
        count={
          max === null
            ? t("list.countPlain", { count: items.length })
            : t("blocks.count", { count: items.length, max })
        }
      >
        {items.length === 0 || table ? null : (
          <ToggleAll
            collapsed={items.every((item) => isCollapsed(item["_uid"]))}
            onToggle={(collapse) => {
              setCollapsed(Object.fromEntries(uids().map((uid) => [uid, collapse] as const)));
            }}
          />
        )}
        {inside && !table ? addControl : null}
      </ItemListHeader>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        accessibility={{ announcements }}
        {...(table ? { modifiers: [withinRows], autoScroll: { canScroll: scrollsInDrag } } : {})}
      >
        <SortableContext
          items={items.map((item) => item["_uid"])}
          strategy={verticalListSortingStrategy}
        >
          {table && group !== null && (editable || items.length > 0) ? (
            <ItemTable
              id={props.id}
              caption={caption}
              group={group}
              editable={editable}
              add={addControl}
            >
              {rows}
            </ItemTable>
          ) : (
            rows
          )}
        </SortableContext>
      </DndContext>
      {inside || table || addControl === null ? null : <div className="flex">{addControl}</div>}
      {atMax ? (
        <p id={maxId} className="text-sm text-muted">
          {t("blocks.max", { max })}
        </p>
      ) : null}
    </div>
  );
}
