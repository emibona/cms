import { FileX, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { mayInPanel } from "../../app/access";
import { addPlace } from "../../app/addPlace";
import { useAdminRouter } from "../../app/adminRouter";
import { typeIcon } from "../../app/navIcons";
import { contentTypeOf, panelSections, siteOf, type SchemaDescription } from "../../data/schema";
import { useSession, type SessionData } from "../../data/session";
import { t, useLanguage } from "../../i18n";
import { Icon } from "../../ui/Icon";
import { useControlProps, useFieldValue, useFormContext, useRenderProbe } from "../Field";
import { useFormState } from "../model";
import { toFormName } from "../paths";
import { LeafDetails, LeafRow, leafTitle } from "../references/LeafRow";
import { ReferenceBox } from "../references/ReferenceBox";
import { RelationPicker, type CreateTarget, type PickedLeaf } from "../references/RelationPicker";
import { RowList } from "../references/RowList";
import type { LeafSummary } from "../refs";
import type { FieldProps } from "../registry";

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? (value as unknown[]).filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Where "Create new" may create a leaf of one of `types`: the first list panel of the type in the
 * site's group, when the user may edit in it. The panel's root comes from the server.
 */
function createCandidate(
  schema: SchemaDescription,
  session: SessionData | null,
  site: string,
  types: readonly string[],
): { type: string; panel: string } | null {
  const group = siteOf(schema, site)?.group.handle;
  if (group === undefined) return null;
  for (const type of types) {
    const panel = panelSections(schema, group)
      .flatMap((section) => section.panels)
      .find((candidate) => candidate.kind === "list" && candidate.content_type === type);
    if (panel !== undefined && mayInPanel(session, site, panel.handle, "edit")) {
      return { type, panel: panel.handle };
    }
  }
  return null;
}

/**
 * Relation: the chosen leaves, picked through the relation picker. A single field is a box as wide
 * as an input that holds the leaf's title, opens the picker and can be emptied, with the leaf's path
 * and status below it; a multiple field lists rows to reorder with a counter and "Add {type}".
 * Writes leaf identifiers in list order.
 */
export function RelationField(props: FieldProps) {
  useRenderProbe(props.name, "RelationField");
  const { value, setValue } = useFieldValue(props);
  const control = useControlProps(props);
  const { form } = useFormContext();
  const router = useAdminRouter();
  const session = useSession();
  useLanguage();
  useFormState(form, (state) => state.refsVersion);
  const options = props.field.options;
  const to = strings(options["to"]);
  const multiple = options["multiple"] === true;
  const max = typeof options["max"] === "number" ? options["max"] : null;
  const target = contentTypeOf(form.schema, to[0]);
  const targetLabel = target === null ? props.field.label : target.label;
  const pluralLabel = target === null ? targetLabel : target.label_plural;
  const ids = (
    Array.isArray(value) ? value : value === null || value === undefined ? [] : [value]
  ).filter((id): id is string => typeof id === "string");
  const current = (name = props.name) => {
    const now = form.getValue(name);
    return (Array.isArray(now) ? now : now === null || now === undefined ? [] : [now]).filter(
      (id): id is string => typeof id === "string",
    );
  };
  const [picking, setPicking] = useState(false);
  const [create, setCreate] = useState<CreateTarget | null>(null);
  const editable = !props.disabled;

  const open = () => {
    setCreate(null);
    setPicking(true);
    const candidate = createCandidate(form.schema, session, form.site, to);
    const type = candidate === null ? null : contentTypeOf(form.schema, candidate.type);
    if (candidate === null || type === null) return;
    void router
      .screenProps("panel", { site: form.site, panel: candidate.panel }, ["parent"])
      .then((loaded) => {
        const place = addPlace(loaded?.["parent"]);
        if (place === null) return;
        setCreate({ type, parent: "leaf" in place ? place.leaf : null });
      });
  };

  // The field is found by its stable path when the leaves arrive: "Create and select" picks after
  // the create and a lookup, when a newer version may have moved or removed an ancestor block and
  // the field's name holds the indexes of an earlier moment. Leaves for a field that is gone are
  // dropped.
  const fieldPath = props.path;
  const pick = (rows: readonly PickedLeaf[]) => {
    if (rows.length === 0) return;
    form.addRefs({ leaves: Object.fromEntries(rows.map((row) => [row.leaf, row])) });
    const name = toFormName(fieldPath, form.values);
    if (name === null) return;
    if (!multiple) {
      form.setValue(name, rows[0]?.leaf ?? null);
      return;
    }
    const list = current(name);
    form.setValue(name, [
      ...list,
      ...rows.map((row) => row.leaf).filter((id) => !list.includes(id)),
    ]);
  };

  /** The icon of an item's type; before it is chosen or loaded that of the first type the field takes. */
  const iconOf = (id: string | undefined): LucideIcon => {
    const summary = id === undefined ? undefined : summaryOf(id);
    return summary === null ? FileX : typeIcon(form.schema, summary?.content_type ?? to[0]);
  };
  const summaryOf = (id: string): LeafSummary | null | undefined => form.refs.leaves.get(id);

  const picker = (
    <RelationPicker
      open={picking}
      onClose={() => {
        setPicking(false);
      }}
      title={
        multiple
          ? t("relation.add", { label: pluralLabel })
          : t("relation.choose", { label: targetLabel })
      }
      site={form.site}
      contentTypes={to}
      multiple={multiple}
      selected={ids}
      self={form.leaf}
      capacity={multiple && max !== null ? Math.max(0, max - ids.length) : null}
      onPick={pick}
      create={create}
      finalFocus={() => document.getElementById(props.id)}
    />
  );

  const describedBy = control["aria-describedby"];
  const onBlur = () => {
    control.onBlur();
  };

  if (!multiple) {
    const id = ids[0];
    return (
      <>
        <ReferenceBox
          id={props.id}
          icon={iconOf(id)}
          title={id === undefined ? null : leafTitle(id, summaryOf(id))}
          placeholder={t("relation.choose", { label: targetLabel })}
          disabled={!editable}
          invalid={control["aria-invalid"] === true}
          describedBy={describedBy}
          onOpen={open}
          onRemove={() => {
            setValue(null);
          }}
          onBlur={onBlur}
          below={
            id === undefined ? null : (
              <LeafDetails
                summary={summaryOf(id)}
                schema={form.schema}
                site={form.site}
                showType={to.length > 1}
              />
            )
          }
        />
        {picker}
      </>
    );
  }

  return (
    <>
      <RowList
        id={props.id}
        ids={ids}
        current={current}
        max={max}
        editable={editable}
        labelOf={(id) => leafTitle(id, summaryOf(id))}
        addLabel={t("relation.add", { label: targetLabel })}
        describedBy={describedBy}
        onAdd={open}
        onBlur={onBlur}
        onChange={setValue}
      >
        {(id) => (
          <>
            <span className="inline-flex shrink-0 text-muted max-md:hidden [&>svg]:size-[17px]">
              <Icon icon={iconOf(id)} name="reference" />
            </span>
            <LeafRow id={id} summary={summaryOf(id)} schema={form.schema} site={form.site} />
          </>
        )}
      </RowList>
      {picker}
    </>
  );
}
