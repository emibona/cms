import type { Modifier } from "@dnd-kit/core";
import { clsx } from "clsx";
import { Ellipsis, GripVertical, Plus } from "lucide-react";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode, Ref } from "react";
import type { FieldDescription, GroupDescription } from "../../data/schema";
import { t, useLanguage } from "../../i18n";
import { Icon } from "../../ui/Icon";
import { Menu, type MenuItem } from "../../ui/Menu";
import { VisuallyHidden } from "../../ui/VisuallyHidden";
import { Field } from "../Field";
import { timeZone } from "../fields/DateTimeField";
import { childPath } from "../paths";
import type { FieldPath } from "../types";
import type { DragHandle } from "./ItemCard";

/** The width of the column with the row number and the handle. */
const NUMBER = 64;
/** The width of the column with the actions. */
const ACTIONS = 44;

/**
 * The width of a column in pixels. It is the least width of a text or an email, which share the room
 * that is left. A form too narrow for them scrolls the table.
 */
const WIDTHS: Readonly<Record<string, number>> = {
  text: 128,
  number: 108,
  boolean: 72,
  "date-time": 188,
  email: 176,
  select: 120,
};
const DATE = 152;

function columnWidth(field: FieldDescription): number {
  if (field.type === "date-time" && field.options["precision"] === "date") return DATE;
  return WIDTHS[field.type] ?? 128;
}

const GROWS: ReadonlySet<string> = new Set(["text", "email"]);

/** A cell of the header or a row: hairlines between the cells, drawn so that they stick along. */
const CELL = "border-b border-border-default p-0 text-left align-top";

/**
 * What stays in view while the table scrolls sideways: the row number, the first field, which says
 * which row it is, and the actions. A shadow falls from them on what scrolls below.
 */
const STICKY = {
  number: "sticky left-0 z-10 border-r",
  first:
    "sticky left-16 z-10 border-r group-data-scrolled/table:shadow-[5px_0_6px_-4px_rgb(22_20_20/0.22)]",
  actions:
    "sticky right-0 z-10 border-l group-data-more/table:shadow-[-5px_0_6px_-4px_rgb(22_20_20/0.22)]",
} as const;

/** The classes of the cell of field `index`: the last one leaves the line to the actions. */
function fieldCell(index: number, count: number, actions: boolean): string {
  if (index === 0) return STICKY.first;
  return actions && index === count - 1 ? "" : "border-r last:border-r-0";
}

/** The controls fill their cell and have no box of their own: the table is the box. */
const CONTROL =
  "[&_.field]:h-11 [&_.field]:w-full [&_.field]:max-w-none [&_.field]:rounded-none [&_.field]:border-0 [&_.field]:bg-transparent [&_.field:not(:focus)]:placeholder:text-transparent";

/** Marks a scroller with `data-scrolled` and `data-more` while columns are out of view. */
function watchScroll(node: HTMLDivElement | null): (() => void) | undefined {
  if (node === null) return undefined;
  const mark = () => {
    node.toggleAttribute("data-scrolled", node.scrollLeft > 0);
    node.toggleAttribute("data-more", node.scrollLeft + node.clientWidth < node.scrollWidth - 1);
  };
  const observer = new ResizeObserver(mark);
  observer.observe(node);
  if (node.firstElementChild !== null) observer.observe(node.firstElementChild);
  node.addEventListener("scroll", mark, { passive: true });
  return () => {
    observer.disconnect();
    node.removeEventListener("scroll", mark);
  };
}

/** Rows move up and down among the rows only: a drag beyond them would scroll the table. */
export const withinRows: Modifier = ({ transform, draggingNodeRect, containerNodeRect }) => {
  if (draggingNodeRect === null || containerNodeRect === null) return { ...transform, x: 0 };
  const up = containerNodeRect.top - draggingNodeRect.top;
  const down = containerNodeRect.bottom - draggingNodeRect.bottom;
  return { ...transform, x: 0, y: Math.min(Math.max(transform.y, up), down) };
};

/** The page scrolls along with a drag, the table does not: sideways it would never stop. */
export function scrollsInDrag(element: Element): boolean {
  return !element.hasAttribute("data-item-table");
}

/** The help text of a column: the field's own, and the time zone of a date with a time. */
function columnHelp(field: FieldDescription): string[] {
  const help = field.help === null ? [] : [field.help];
  return field.type === "date-time" && field.options["precision"] !== "date"
    ? [...help, t("field.timeZone", { zone: timeZone() })]
    : help;
}

function helpId(id: string, field: FieldDescription): string {
  return `${id}-${field.handle}-column-help`;
}

/**
 * The items of a list as a table: a column per field of the group, with its label and help, and
 * `add` as its last line. It is one box, like a field; without items it shows its columns.
 */
export function ItemTable({
  id,
  caption,
  group,
  editable,
  add,
  children,
}: {
  /** The DOM id of the list field. */
  id: string;
  caption: string;
  group: GroupDescription;
  editable: boolean;
  /** The button that adds a row (`AddRowButton`). */
  add: ReactNode;
  children: ReactNode;
}) {
  useLanguage();
  const first = group.fields[0];
  const heading = `${CELL} border-border-raised bg-surface-subtle`;
  return (
    <div data-dense className="rounded-md border border-border-strong bg-surface">
      {/* The number, the first field and the actions stay in view; a cell that takes focus scrolls
          clear of them. A reader's table has no control that takes focus, so there the box itself
          does, to scroll with the keyboard. */}
      <div
        ref={watchScroll}
        data-item-table
        className="group/table overflow-x-auto"
        style={{
          scrollPaddingLeft: NUMBER + (first === undefined ? 0 : columnWidth(first)) + 8,
          scrollPaddingRight: ACTIONS + 8,
        }}
        {...(editable ? {} : { tabIndex: 0, role: "region", "aria-label": caption })}
      >
        <table className="w-full border-separate border-spacing-0 text-base">
          <caption>
            <VisuallyHidden>{caption}</VisuallyHidden>
          </caption>
          <thead>
            <tr>
              <th
                scope="col"
                className={clsx(heading, STICKY.number)}
                style={{ width: NUMBER, minWidth: NUMBER }}
              >
                <VisuallyHidden>{t("table.row")}</VisuallyHidden>
              </th>
              {group.fields.map((field, index) => {
                const help = columnHelp(field);
                const width = columnWidth(field);
                return (
                  <th
                    key={field.handle}
                    scope="col"
                    className={clsx(
                      heading,
                      "px-3! py-[9px]! text-sm font-medium text-text",
                      fieldCell(index, group.fields.length, editable),
                    )}
                    style={GROWS.has(field.type) ? { minWidth: width } : { width, minWidth: width }}
                  >
                    {field.label}
                    {field.required ? (
                      <span aria-hidden="true" className="ml-1 text-accent">
                        *
                      </span>
                    ) : null}
                    {help.length === 0 ? null : (
                      <span id={helpId(id, field)} className="block text-xs font-normal text-muted">
                        {help.join(" ")}
                      </span>
                    )}
                  </th>
                );
              })}
              {editable ? (
                <th
                  scope="col"
                  className={clsx(heading, STICKY.actions)}
                  style={{ width: ACTIONS, minWidth: ACTIONS }}
                >
                  <VisuallyHidden>{t("table.actions")}</VisuallyHidden>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      {add}
    </div>
  );
}

/** The last line of the table: a button as wide as the table, its text below the first column. */
export function AddRowButton({
  children,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className" | "type"> & { children: string }) {
  return (
    <button
      type="button"
      {...rest}
      className="flex h-11 w-full items-center text-left text-base font-medium text-body hover:bg-surface-subtle hover:text-text aria-disabled:bg-surface-sunken aria-disabled:text-muted"
    >
      <span className="flex w-16 shrink-0 justify-center">
        <Icon icon={Plus} name="plus" />
      </span>
      <span className="truncate px-3">{children}</span>
    </button>
  );
}

/** One item as a row: its number with the drag handle, a cell per field, and its actions. */
export function TableRow({
  id,
  group,
  name,
  path,
  row,
  editable,
  actions,
  handle,
  nodeRef,
  style,
  dragging,
  handleId,
  menuFinalFocus,
  onEnter,
}: {
  /** The DOM id of the list field. */
  id: string;
  group: GroupDescription;
  /** The form's name of the item. */
  name: string;
  path: FieldPath;
  /** The number of the row, from 1. */
  row: number;
  editable: boolean;
  actions: readonly MenuItem[];
  handle: DragHandle | null;
  nodeRef: Ref<HTMLTableRowElement>;
  style: CSSProperties;
  dragging: boolean;
  /** The DOM id of the drag handle. */
  handleId: string;
  /** Where focus goes when the actions menu closes; `true` for the actions button. */
  menuFinalFocus: () => boolean;
  /** Enter in the input of the field `handle`: on to the row below. */
  onEnter: (handle: string) => void;
}) {
  useLanguage();
  const surface = editable ? "bg-surface" : "bg-surface-sunken";
  return (
    <tr
      ref={nodeRef}
      style={style}
      className={clsx(!editable && "last:*:border-b-0", dragging && "relative z-20 shadow-overlay")}
    >
      <th
        scope="row"
        className={clsx(CELL, surface, STICKY.number, "text-sm font-normal text-muted")}
      >
        <span className="flex h-11 items-center gap-1 pl-[7px]">
          {handle === null ? (
            <span className="w-1.5" />
          ) : (
            <button
              ref={handle.ref}
              id={handleId}
              type="button"
              {...handle.props}
              aria-label={t("table.reorder", { n: row })}
              // A touch on the handle drags; elsewhere it scrolls the page.
              className="inline-flex h-8 w-6.5 shrink-0 cursor-grab touch-none items-center justify-center rounded-sm hover:bg-surface-sunken"
            >
              <Icon icon={GripVertical} name="grip-vertical" />
            </button>
          )}
          {row}
        </span>
      </th>
      {group.fields.map((field, index) => (
        <td
          key={field.handle}
          className={clsx(
            CELL,
            surface,
            CONTROL,
            fieldCell(index, group.fields.length, editable),
            // The halo of a focused control falls over the cells around it.
            index === 0 ? "focus-within:z-11" : "relative focus-within:z-1",
            "has-aria-invalid:outline has-aria-invalid:-outline-offset-1 has-aria-invalid:outline-danger",
          )}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
            if (!(event.target instanceof HTMLInputElement)) return;
            event.preventDefault();
            onEnter(field.handle);
          }}
        >
          <Field
            field={field}
            name={`${name}.${field.handle}`}
            path={childPath(path, { field: field.handle })}
            cell={{
              row,
              helpId: columnHelp(field).length === 0 ? null : helpId(id, field),
            }}
          />
        </td>
      ))}
      {editable ? (
        <td className={clsx(CELL, surface, STICKY.actions)}>
          <Menu
            label={t("table.actionsFor", { n: row })}
            trigger={<Icon icon={Ellipsis} name="ellipsis" />}
            triggerClassName="inline-flex h-11 w-full items-center justify-center text-body hover:bg-surface-sunken data-popup-open:bg-surface-sunken"
            items={actions}
            finalFocus={menuFinalFocus}
          />
        </td>
      ) : null}
    </tr>
  );
}
