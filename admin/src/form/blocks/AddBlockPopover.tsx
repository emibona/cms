// "Add block": a popover listing the block types a blocks field allows, under their group
// headings, each with its icon, label and description; a filter when more than five are allowed.

import { Search } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { blockOf, type BlockDescription, type FieldDescription } from "../../data/schema";
import { t, useLanguage } from "../../i18n";
import { Icon } from "../../ui/Icon";
import { AnchoredPopover } from "../../ui/Popover";
import { INPUT } from "../fields/styles";
import { useFormContext } from "../Field";
import { contentIcon } from "../../ui/contentIcons";

/** Above this many allowed types the popover has a filter. */
const FILTER_ABOVE = 5;

interface Section {
  heading: string | null;
  blocks: BlockDescription[];
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? (value as unknown[]).filter((item): item is string => typeof item === "string")
    : [];
}

/** The allowed block types of a field, under the field's group headings, in declared order. */
export function blockSections(
  field: FieldDescription,
  lookup: (handle: string) => BlockDescription | null,
): Section[] {
  const allowed = strings(field.options["blocks"]);
  const groups = Array.isArray(field.options["groups"])
    ? (field.options["groups"] as unknown[]).filter(
        (group): group is { label: string; blocks: unknown } =>
          typeof group === "object" && group !== null,
      )
    : [];
  const placed = new Set<string>();
  const sections: Section[] = [];
  for (const group of groups) {
    const blocks = strings(group.blocks)
      .filter((handle) => allowed.includes(handle))
      .map(lookup)
      .filter((block): block is BlockDescription => block !== null);
    for (const block of blocks) placed.add(block.handle);
    if (blocks.length > 0) sections.push({ heading: group.label, blocks });
  }
  const rest = allowed
    .filter((handle) => !placed.has(handle))
    .map(lookup)
    .filter((block): block is BlockDescription => block !== null);
  if (rest.length > 0) sections.push({ heading: null, blocks: rest });
  return sections;
}

export function AddBlockPopover({
  open,
  anchor,
  field,
  onChoose,
  onClose,
}: {
  open: boolean;
  anchor: Element | null;
  field: FieldDescription;
  /** A type was chosen; focus moves to the new block, so the popover gives none back. */
  onChoose: (block: BlockDescription) => void;
  onClose: () => void;
}) {
  const chosen = useRef(false);
  const popup = useRef<HTMLDivElement>(null);
  // Each opening starts with an empty filter; the content stays mounted while the popover closes,
  // so focus does not fall back into it on its way out.
  const [opening, setOpening] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpening((n) => n + 1);
  }
  useEffect(() => {
    if (open) chosen.current = false;
  }, [open]);
  return (
    <AnchoredPopover
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      anchor={anchor}
      title={t("blocks.add")}
      hideTitle
      sheet
      align="center"
      className="w-90 border border-border-default bg-surface-raised p-3.5 text-text shadow-overlay outline-none max-md:w-full"
      initialFocus={() => popup.current?.querySelector<HTMLElement>("[data-initial-focus]") ?? null}
      finalFocus={() => (chosen.current ? false : null)}
    >
      <div ref={popup}>
        <Body
          key={opening}
          field={field}
          onChoose={(block) => {
            chosen.current = true;
            onChoose(block);
          }}
        />
      </div>
    </AnchoredPopover>
  );
}

function Body({
  field,
  onChoose,
}: {
  field: FieldDescription;
  onChoose: (block: BlockDescription) => void;
}) {
  const { form } = useFormContext();
  useLanguage();
  const id = useId();
  const [query, setQuery] = useState("");
  const options = useRef(new Map<string, HTMLElement>());
  const sections = blockSections(field, (handle) => blockOf(form.schema, handle));
  const total = sections.reduce((sum, section) => sum + section.blocks.length, 0);
  const withFilter = total > FILTER_ABOVE;
  const needle = query.trim().toLowerCase();
  const visible = sections
    .map((section) => ({
      ...section,
      blocks: section.blocks.filter(
        (block) => needle === "" || block.label.toLowerCase().includes(needle),
      ),
    }))
    .filter((section) => section.blocks.length > 0);
  const order = visible.flatMap((section) => section.blocks);

  const focusAt = (index: number) => {
    const block = order[Math.max(0, Math.min(index, order.length - 1))];
    if (block !== undefined) options.current.get(block.handle)?.focus();
  };

  const onFilterKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusAt(0);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const first = order[0];
      if (first !== undefined) onChoose(first);
    }
  };

  const onOptionKey = (event: KeyboardEvent<HTMLDivElement>, index: number) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        focusAt(index + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        if (index === 0 && withFilter) document.getElementById(`${id}-filter`)?.focus();
        else focusAt(index - 1);
        break;
      case "Enter":
      case " ": {
        event.preventDefault();
        const block = order[index];
        if (block !== undefined) onChoose(block);
        break;
      }
      default:
        break;
    }
  };

  return (
    <div className="flex flex-col gap-2">
      {withFilter ? (
        <span className="relative flex items-center">
          <span className="pointer-events-none absolute left-3 text-muted">
            <Icon icon={Search} name="search" />
          </span>
          <input
            id={`${id}-filter`}
            type="search"
            aria-label={t("blocks.filter")}
            placeholder={t("blocks.filter")}
            value={query}
            data-initial-focus=""
            onChange={(event) => {
              setQuery(event.target.value);
            }}
            onKeyDown={onFilterKey}
            className={`${INPUT} h-control! pl-9`}
          />
        </span>
      ) : null}
      <div
        role="listbox"
        aria-label={t("blocks.add")}
        className="flex max-h-[min(30rem,55dvh)] flex-col gap-2 overflow-y-auto"
      >
        {visible.map((section, sectionIndex) => (
          <div
            key={section.heading ?? `rest-${String(sectionIndex)}`}
            role="group"
            aria-labelledby={
              section.heading === null ? undefined : `${id}-group-${String(sectionIndex)}`
            }
            className="flex flex-col"
          >
            {section.heading === null ? null : (
              <div
                id={`${id}-group-${String(sectionIndex)}`}
                className="px-3 pt-1 pb-[3px] text-xs font-medium text-muted"
              >
                {section.heading}
              </div>
            )}
            {section.blocks.map((block) => {
              const index = order.indexOf(block);
              const optionId = `${id}-${block.handle}`;
              const description = block.help === null ? null : block.help;
              return (
                <div
                  key={block.handle}
                  ref={(element) => {
                    if (element === null) options.current.delete(block.handle);
                    else options.current.set(block.handle, element);
                  }}
                  role="option"
                  aria-selected={false}
                  tabIndex={-1}
                  aria-labelledby={`${optionId}-label`}
                  aria-describedby={description === null ? undefined : `${optionId}-description`}
                  {...(!withFilter && index === 0 ? { "data-initial-focus": "" } : {})}
                  onClick={() => {
                    onChoose(block);
                  }}
                  onKeyDown={(event) => {
                    onOptionKey(event, index);
                  }}
                  className="flex items-center gap-3 px-3 py-2 outline-none hover:bg-surface-sunken focus:bg-surface-sunken"
                >
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-border-raised bg-surface text-body [&>svg]:size-[18px]">
                    <Icon icon={contentIcon(block.icon)} name={block.icon ?? "blocks"} />
                  </span>
                  <span className="flex flex-col">
                    <span id={`${optionId}-label`} className="text-base font-medium text-text">
                      {block.label}
                    </span>
                    {/* The option is named by its label and described by this. */}
                    {description === null ? null : (
                      <span id={`${optionId}-description`} className="text-sm text-muted">
                        {description}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
        {order.length === 0 ? (
          <p className="px-2 py-1 text-base text-muted">{t("blocks.noMatch")}</p>
        ) : null}
      </div>
    </div>
  );
}
