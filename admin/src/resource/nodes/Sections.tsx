// The sections of a detail: fields, a checklist, a list of labels, a table of an array member, a
// related table over another read, and an inline form.

import { clsx } from "clsx";
import { Check, Minus } from "lucide-react";
import { useId, useState } from "react";
import { useAdminRouter } from "../../app/adminRouter";
import { useSchema } from "../../data/schema";
import { t } from "../../i18n";
import { Icon } from "../../ui/Icon";
import { VisuallyHidden } from "../../ui/VisuallyHidden";
import { useToasts } from "../../ui/Toast";
import { useDescription } from "../context";
import { showActionError } from "../errors";
import type { Key } from "../layout";
import { memberAt, str, type RefScope } from "../refs";
import { tableInput, useTableRows } from "../rows";
import { labelText, textOf } from "../texts";
import type { ResourceJson, Rows, SectionJson, TableJson } from "../types";
import { CellValue, Person, UnsupportedNode } from "./Cell";
import { HeaderControls } from "./Controls";
import { Part } from "./Part";
import { ResourceForm } from "./ResourceForm";
import { ResourceTable } from "./ResourceTable";

/**
 * A related table: its rows from the screen's data until its search, sort, page or a filter changes
 * or a row went; then read with the index's read input of its own query (rows.ts).
 */
function RelatedTable({
  name,
  table,
  resource,
  scope,
  heading,
}: {
  name: string;
  table: TableJson;
  resource: ResourceJson;
  scope: RefScope;
  heading: () => HTMLElement | null;
}) {
  // `null` until the table reads its rows itself.
  const [query, setQuery] = useState<Record<string, string> | null>(null);
  const loaded = memberAt(scope.data, `related.${name}`) as Rows | null;
  const read = useTableRows(
    table.read,
    query === null ? null : tableInput(table, resource, scope, query),
    loaded,
  );
  const reload = () => {
    setQuery((current) => current ?? {});
    read.reload();
  };
  return (
    <>
      <HeaderControls
        controls={table.header_controls}
        resource={resource}
        scope={scope}
        place="part"
      />
      <ResourceTable
        table={table}
        resource={resource}
        rows={query === null ? loaded : (read.rows ?? loaded)}
        scope={scope}
        query={query ?? {}}
        options={null}
        heading={heading}
        idBase={`related-${name}`}
        onQuery={setQuery}
        reload={reload}
        failure={
          query === null || read.failure === null ? null : { error: read.failure, retry: reload }
        }
      />
    </>
  );
}

/** Values with whether the record has them: a check or a dash, and the same in words. */
function Marks({
  items,
  name,
  yes,
  no,
  className,
}: {
  /** The accessible name of the list. */
  name: string;
  items: readonly { value: string; label: string; held: boolean }[];
  yes: string;
  no: string;
  className: string;
}) {
  return (
    <ul aria-label={name} className={className}>
      {items.map((item) => (
        <li
          key={item.value}
          className={clsx(
            "flex items-center gap-2 text-base",
            item.held ? "text-text [&>svg]:text-success" : "text-muted",
          )}
        >
          <Icon icon={item.held ? Check : Minus} name={item.held ? "check" : "minus"} />
          {item.label}
          <VisuallyHidden>{`: ${item.held ? yes : no}`}</VisuallyHidden>
        </li>
      ))}
    </ul>
  );
}

/** Who a row of a role is about: a person with two scopes has two rows. */
function holderOf(item: unknown): string {
  return str(memberAt(item, "user"));
}

/** Oxleaf's own capabilities, in the order a role lists them. */
const CAPABILITIES = [
  "assets.view",
  "assets.upload",
  "assets.edit",
  "assets.delete",
  "redirects.view",
  "redirects.manage",
  "users.manage",
  "audit.view",
  "tokens.manage_all",
  "trash.empty",
];

/** One section of a detail. */
export function DetailSection({
  section,
  resource,
  scope,
  recordId,
  detailRead,
  heading,
  hints = {},
  formId,
  onSaving,
}: {
  section: SectionJson;
  resource: ResourceJson;
  scope: RefScope;
  recordId: string;
  detailRead: { read: string; keyInput: string } | null;
  heading: () => HTMLElement | null;
  /** What the section about a member of the record says below its heading. */
  hints?: Readonly<Record<string, Key>>;
  /** The id of the section's form, when its submit button stands in the bar. */
  formId?: string;
  onSaving?: (saving: boolean) => void;
}) {
  const schema = useSchema();
  const description = useDescription();
  const router = useAdminRouter();
  const toasts = useToasts();
  const headingId = useId();
  const textScope = { ...scope, resource, schema };
  const record = scope.record;
  const hint = (member: string): string | null => {
    const key = hints[member];
    return key === undefined ? null : t(key);
  };
  switch (section.kind) {
    case "fields": {
      if (!("columns" in section) || !("heading" in section)) return <UnsupportedNode />;
      return (
        <Part
          heading={
            section.heading === null ? t("resource.details") : textOf(section.heading, textScope)
          }
        >
          <dl>
            {section.columns.map((column, index) => (
              <div
                key={index}
                className="flex min-h-[60px] items-center justify-between gap-6 border-b border-border-default py-3.5 first:pt-0 max-lg:first:pt-1"
              >
                <dt className="shrink-0 text-sm text-muted">{textOf(column.header, textScope)}</dt>
                <dd className="min-w-0 text-right text-base font-medium wrap-anywhere text-body">
                  <CellValue column={column} row={record} scope={scope} resource={resource} />
                </dd>
              </div>
            ))}
          </dl>
        </Part>
      );
    }
    case "checklist": {
      if (!("rows" in section)) return <UnsupportedNode />;
      const held = memberAt(record, section.member);
      const values = Array.isArray(held) ? held.map(String) : [];
      const yes = textOf(section.yes, textScope);
      const no = textOf(section.no, textScope);
      return (
        <Part heading={textOf(section.heading, textScope)} hint={hint(section.member)}>
          <Marks
            name={textOf(section.heading, textScope)}
            items={section.rows.map(([value, label]) => ({
              value,
              label: textOf(label, textScope),
              held: values.includes(value),
            }))}
            yes={yes}
            no={no}
            className="flex flex-wrap gap-x-6 gap-y-3 max-md:gap-x-3"
          />
          <p
            aria-hidden="true"
            className="flex gap-6 border-t border-border-default pt-3.5 text-sm text-muted"
          >
            <span className="flex items-center gap-2 font-medium text-success">
              <Icon icon={Check} name="check" />
              {yes}
            </span>
            <span className="flex items-center gap-2">
              <Icon icon={Minus} name="minus" />
              {no}
            </span>
          </p>
        </Part>
      );
    }
    case "list": {
      if (!("source" in section) || !("member" in section)) return <UnsupportedNode />;
      const items = memberAt(record, section.member);
      const held = (Array.isArray(items) ? (items as unknown[]) : []).map(String);
      const label = (value: string) => labelText(section.source, value, description, schema);
      if (section.source !== "capability") {
        return (
          <Part heading={textOf(section.heading, textScope)} hint={hint(section.member)}>
            <ul className="flex flex-col gap-3 text-base text-text">
              {held.map((item) => (
                <li key={item}>{label(item)}</li>
              ))}
            </ul>
          </Part>
        );
      }
      // Every capability there is, so that what a role lacks shows too.
      const all = [
        ...new Set([...CAPABILITIES, ...Object.keys(description.labels.capabilities), ...held]),
      ].map((value) => ({ value, label: label(value), held: held.includes(value) }));
      return (
        <Part heading={textOf(section.heading, textScope)} hint={hint(section.member)}>
          <div className="grid gap-x-8 gap-y-[11px] md:grid-cols-2">
            {[true, false].map((has) => {
              const part = all.filter((item) => item.held === has);
              return part.length === 0 ? null : (
                <Marks
                  key={String(has)}
                  name={`${textOf(section.heading, textScope)}: ${t(has ? "roles.allowed" : "roles.notAllowed")}`}
                  items={part}
                  yes={t("roles.allowed")}
                  no={t("roles.notAllowed")}
                  className="flex flex-col gap-[11px]"
                />
              );
            })}
          </div>
        </Part>
      );
    }
    case "table": {
      if (!("columns" in section) || !("member" in section) || !("heading" in section)) {
        return <UnsupportedNode />;
      }
      const items = memberAt(record, section.member);
      const list = Array.isArray(items) ? (items as unknown[]) : [];
      const [first, ...others] = section.columns;
      const title = textOf(section.heading, textScope);
      const key = hints[section.member];
      return (
        <Part
          heading={title}
          hint={key === undefined ? null : t(key, { n: new Set(list.map(holderOf)).size })}
        >
          <ul aria-label={title}>
            {list.map((item, index) => {
              const name = first?.avatar === true ? memberAt(item, first.member ?? "") : null;
              const value =
                first === undefined ? null : (
                  <CellValue column={first} row={item} scope={scope} resource={resource} />
                );
              return (
                <li
                  key={index}
                  className="flex min-h-[61px] items-center justify-between gap-6 border-b border-border-default py-2.5"
                >
                  <span className="min-w-0 text-base font-medium wrap-anywhere text-text">
                    {typeof name === "string" ? (
                      <Person name={name} current={memberAt(item, "user") === scope.user}>
                        {value}
                      </Person>
                    ) : (
                      value
                    )}
                  </span>
                  <span className="flex flex-col items-end gap-0.5 text-right text-sm wrap-anywhere text-body">
                    {others.map((column, columnIndex) => (
                      <span key={columnIndex}>
                        {/* One value speaks for itself; more of them need their names. */}
                        {others.length === 1 ? null : (
                          <span className="text-muted">{`${textOf(column.header, textScope)}: `}</span>
                        )}
                        <CellValue column={column} row={item} scope={scope} resource={resource} />
                      </span>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        </Part>
      );
    }
    case "related": {
      if (!("table" in section) || !("name" in section)) return <UnsupportedNode />;
      return (
        <section className="flex flex-col pt-4">
          {section.heading === null ? null : (
            <h2 className="pb-4 text-lg font-semibold text-text">
              {textOf(section.heading, textScope)}
            </h2>
          )}
          <RelatedTable
            name={section.name}
            table={section.table}
            resource={resource}
            scope={scope}
            heading={heading}
          />
        </section>
      );
    }
    case "form": {
      if (!("form" in section)) return <UnsupportedNode />;
      const form = section.form;
      const input: Record<string, unknown> =
        detailRead === null ? {} : { [detailRead.keyInput]: recordId };
      return (
        <ResourceForm
          form={form}
          resource={resource}
          scope={scope}
          input={input}
          record={record}
          source={detailRead === null ? null : { ...detailRead, id: recordId }}
          // Two tabs can have a form for the same action, and both stay in the document.
          idPrefix={`${headingId}-`}
          guardTitle={textOf(resource.singular, textScope)}
          parted
          {...(formId === undefined ? {} : { formId })}
          {...(onSaving === undefined ? {} : { onSaving })}
          onDone={async (output, sent) => {
            if (form.success.toast !== null) {
              toasts.success(textOf(form.success.toast, { ...textScope, input: sent, output }));
            }
            await router.ensureReloaded(sent);
          }}
          onError={(error) => {
            showActionError(error, form.errors, toasts, textScope);
          }}
        />
      );
    }
    default:
      return <UnsupportedNode />;
  }
}
