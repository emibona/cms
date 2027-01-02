// The body of a leaf form: the "* Required" legend, the error summary and the fields, on the
// content type's tabs when it has them.

import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { clsx } from "clsx";
import { ArrowDown, ArrowRight, CircleAlert, Globe } from "lucide-react";
import { contentTypeOf, type FieldDescription } from "../data/schema";
import { t, tMessage, useLanguage } from "../i18n";
import { Icon } from "../ui/Icon";
import { Tabs } from "../ui/Tabs";
import {
  AloneContext,
  argsOf,
  controlId,
  Field,
  FormContext,
  type FormContextValue,
} from "./Field";
import { FieldGrid } from "./FieldGrid";
import { isVisible, summaryProblems, useFormState, type FormState, type LeafForm } from "./model";
import { formatFieldPath, isSlugPath, toFormName } from "./paths";
import { SLUG_PATH, type FieldPath, type Problem } from "./types";
import { pathLabels } from "./validation/labels";

/** The handle of the tab "Content" that a slot adds to a content type without tabs. */
const CONTENT_TAB = "content";

/** The tab a field path lies on: the tab of its top-level field. */
function tabOf(fields: readonly FieldDescription[], path: FieldPath): string | null {
  const first = path[0];
  if (first === undefined || !("field" in first)) return null;
  return fields.find((field) => field.handle === first.field)?.tab ?? null;
}

/** The number of visible problems on each tab, as one comparable string `tab:n,…`. */
function tabCounts(state: FormState, fields: readonly FieldDescription[]): string {
  const counts = new Map<string, number>();
  for (const problem of state.problems) {
    if (!isVisible(state, problem)) continue;
    const tab = tabOf(fields, problem.path);
    if (tab !== null) counts.set(tab, (counts.get(tab) ?? 0) + 1);
  }
  return [...counts.entries()].map(([tab, n]) => `${tab}:${String(n)}`).join(",");
}

/**
 * The error summary: the visible problems of the attempted action as links to their fields. It
 * takes focus when an attempt fails and disappears when nothing is left.
 */
function ErrorSummary({
  form,
  title,
  onOpen,
  isElsewhere,
  idPrefix,
}: {
  form: LeafForm;
  title: string;
  onOpen: (path: FieldPath) => void;
  /** Whether a problem's field is not on this tab, for the arrow of its link. */
  isElsewhere: (path: FieldPath) => boolean;
  idPrefix: string;
}) {
  useLanguage();
  const headingId = useId();
  const action = useFormState(form, (state) => state.summary);
  const focus = useFormState(form, (state) => state.summaryFocus);
  const key = useFormState(form, (state) =>
    summaryProblems(state)
      .map(
        (problem) =>
          `${formatFieldPath(problem.path)}|${problem.key}|${JSON.stringify(problem.args)}`,
      )
      .join("\u0000"),
  );
  const ref = useRef<HTMLDivElement>(null);
  const problems = useMemo(() => (key === "" ? [] : summaryProblems(form.getState())), [key, form]);
  useEffect(() => {
    if (focus > 0) ref.current?.focus();
  }, [focus]);
  if (action === null || problems.length === 0) return null;
  const heading =
    action === "publish"
      ? t("validation.summaryPublish", { n: problems.length })
      : t("validation.summary", { n: problems.length });
  const entry = (problem: Problem) => {
    const message = tMessage(problem.key, argsOf(problem, form.schema));
    const resolves = isSlugPath(problem.path) || toFormName(problem.path, form.values) !== null;
    const labels = isSlugPath(problem.path)
      ? [t("leaf.slug")]
      : pathLabels(problem.path, form.schema, form.contentType, form.values.fields);
    const text = resolves ? `${labels.join(" › ")}: ${message}` : `${title}: ${message}`;
    return { text, resolves };
  };
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="region"
      aria-labelledby={headingId}
      // It looks like a `Banner`, which the text editor's bundle holds no code of.
      className="flex items-start gap-2.5 rounded-md bg-danger-subtle px-[15px] py-[13px] text-base text-danger"
    >
      <span className="shrink-0 py-0.5">
        <Icon icon={CircleAlert} name="circle-alert" />
      </span>
      <div className="flex min-w-0 flex-col gap-1 wrap-anywhere">
        <h2 id={headingId} className="font-medium">
          {heading}
        </h2>
        <ul className="flex flex-col gap-1 text-sm font-medium">
          {problems.map((problem) => {
            const { text, resolves } = entry(problem);
            const id = controlId(isSlugPath(problem.path) ? SLUG_PATH : problem.path, idPrefix);
            return (
              <li key={`${formatFieldPath(problem.path)}|${problem.key}`}>
                {resolves ? (
                  <a
                    href={`#${id}`}
                    className="underline-offset-2 hover:underline [&>svg]:ml-1.5 [&>svg]:inline [&>svg]:size-3.5"
                    onClick={(event: MouseEvent) => {
                      event.preventDefault();
                      onOpen(problem.path);
                    }}
                  >
                    {text}
                    {isElsewhere(problem.path) ? (
                      <Icon icon={ArrowRight} name="arrow-right" />
                    ) : (
                      <Icon icon={ArrowDown} name="arrow-down" />
                    )}
                  </a>
                ) : (
                  <span>{text}</span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** The fields of one tab or of the whole form. */
const FieldList = memo(function FieldList({
  fields,
  groupName,
  titleField,
  afterTitle,
}: {
  fields: readonly FieldDescription[];
  groupName: string;
  titleField?: string | undefined;
  afterTitle?: ReactNode;
}) {
  // Behind `memo`, a language switch reaches this list only through its own subscription
  // (admin-architecture.md 9.5).
  useLanguage();
  return (
    <div className="flex flex-col gap-6">
      <AloneContext.Provider value={fields.length === 1}>
        <FieldGrid fields={fields}>
          {(field) => {
            const own = (
              <Field
                field={field}
                name={`fields.${field.handle}`}
                path={[{ field: field.handle }]}
              />
            );
            if (field.handle !== titleField || !afterTitle) return own;
            return (
              <div className="flex flex-col gap-6">
                {own}
                {afterTitle}
              </div>
            );
          }}
        </FieldGrid>
      </AloneContext.Provider>
      {/* What the globe after a label means. Each of these fields has it as its description. */}
      {fields.some((field) => field.shared) ? (
        <p aria-hidden="true" className="flex items-center gap-2 text-sm text-muted">
          <Icon icon={Globe} name="globe" />
          {t("field.sharedHelp", { group: groupName })}
        </p>
      ) : null}
    </div>
  );
});

export interface LeafFormViewProps extends Omit<FormContextValue, "form"> {
  form: LeafForm;
  /** The selected tab; the first when absent or unknown. */
  tab?: string | null;
  onTabChange?: (tab: string) => void;
  /** The summary opens the slug, which lies outside this form: its place must show it. */
  onRevealSlug?: () => void;
  /**
   * Tabs after the content type's own: the leaf slots. Without own tabs a first tab "Content" holds
   * the whole form.
   */
  slots?: readonly { value: string; label: string; panel: ReactNode }[];
  /** The messages of the screen, which stand above the fields on every tab. */
  notices?: ReactNode;
  /** What stands below the title field, such as the slug where no aside shows it. */
  afterTitle?: ReactNode;
  /** The form's title, for problems whose path names no field. */
  title: string;
}

/** The body of a leaf form. */
export function LeafFormView({
  form,
  tab,
  onTabChange,
  onRevealSlug,
  slots = [],
  title,
  readOnly,
  editShared,
  groupName,
  leaf,
  idPrefix = "",
  follow = null,
  notices,
  afterTitle,
}: LeafFormViewProps) {
  useLanguage();
  const type = contentTypeOf(form.schema, form.contentType);
  const fields = useMemo(() => type?.fields ?? [], [type]);
  const ownTabs = type?.tabs ?? [];
  // A content type without tabs gets the tab "Content" when a slot adds a tab.
  const tabs =
    ownTabs.length === 0 && slots.length > 0 ? [{ handle: CONTENT_TAB, label: null }] : ownTabs;
  const handles = [
    ...tabs.map((candidate) => candidate.handle),
    ...slots.map((slot) => slot.value),
  ];
  const [ownTab, setOwnTab] = useState<string | null>(null);
  const selected = handles.find((handle) => handle === (tab ?? ownTab)) ?? handles[0] ?? null;
  const counts = useFormState(form, (state) => tabCounts(state, fields));
  const pendingFocus = useRef<FieldPath | null>(null);
  const [, setFocusRequest] = useState(0);
  const contextValue = useMemo<FormContextValue>(
    () => ({ form, readOnly, editShared, groupName, leaf, idPrefix, follow }),
    [form, readOnly, editShared, groupName, leaf, idPrefix, follow],
  );

  const select = (next: string) => {
    setOwnTab(next);
    onTabChange?.(next);
  };

  // A field opened from the summary takes focus once its tab shows it and its collapsed blocks
  // and items have expanded, which can take a few frames. When it does not show in time the
  // request lapses, so a later render does not move focus there.
  useEffect(() => {
    const path = pendingFocus.current;
    if (path === null) return undefined;
    let frames = 0;
    let handle = 0;
    const attempt = () => {
      if (pendingFocus.current !== path) return;
      const element = document.getElementById(controlId(path, idPrefix));
      if (element !== null) {
        pendingFocus.current = null;
        element.scrollIntoView({ block: "center" });
        element.focus();
        return;
      }
      frames += 1;
      if (frames < 120) handle = requestAnimationFrame(attempt);
      else pendingFocus.current = null;
    };
    attempt();
    return () => {
      cancelAnimationFrame(handle);
    };
  });

  const tabFor = (path: FieldPath) =>
    ownTabs.length === 0 && tabs.length > 0 ? CONTENT_TAB : tabOf(fields, path);
  const open = (path: FieldPath) => {
    const target = tabFor(path);
    if (target !== null && target !== selected) select(target);
    form.revealPath(path);
    if (isSlugPath(path)) onRevealSlug?.();
    pendingFocus.current = isSlugPath(path) ? SLUG_PATH : path;
    setFocusRequest((n) => n + 1);
  };

  const legend = fields.some((field) => field.required) ? (
    <p className="shrink-0 text-sm text-muted">{t("form.requiredLegend")}</p>
  ) : null;
  const countOf = (handle: string): number => {
    const found = counts.split(",").find((part) => part.startsWith(`${handle}:`));
    return found === undefined ? 0 : Number(found.slice(handle.length + 1));
  };

  const list = (shown: readonly FieldDescription[]) => (
    <FieldList
      fields={shown}
      groupName={groupName}
      titleField={type?.title}
      afterTitle={afterTitle}
    />
  );

  const messages = (
    <div className={clsx("flex flex-col gap-4 empty:hidden", tabs.length > 0 && "mt-5")}>
      <ErrorSummary
        form={form}
        title={title}
        onOpen={open}
        isElsewhere={(path) => {
          const target = tabFor(path);
          return isSlugPath(path) || (target !== null && target !== selected);
        }}
        idPrefix={idPrefix}
      />
      {notices}
    </div>
  );

  return (
    <FormContext.Provider value={contextValue}>
      <div className="flex flex-col gap-4">
        {tabs.length === 0 ? messages : null}
        {tabs.length === 0 ? legend : null}
        {tabs.length === 0 || selected === null ? (
          list(fields)
        ) : (
          <Tabs
            label={t("leaf.sections")}
            // The row of tabs brings its own room above it.
            className="first:-mt-4"
            aside={legend}
            below={messages}
            value={selected}
            onValueChange={select}
            tabs={[
              ...tabs.map((candidate) => {
                if (candidate.label === null) {
                  return {
                    value: candidate.handle,
                    label: t("resource.slot.contentTab"),
                    panel: list(fields),
                  };
                }
                const label = candidate.label;
                const n = countOf(candidate.handle);
                return {
                  value: candidate.handle,
                  label,
                  ...(n === 0 ? {} : { name: t("leaf.tabProblems", { tab: label, n }), badge: n }),
                  panel: list(fields.filter((field) => field.tab === candidate.handle)),
                };
              }),
              ...slots,
            ]}
          />
        )}
        {fields.some((field) => field.handle === type?.title) ? null : afterTitle}
      </div>
    </FormContext.Provider>
  );
}
