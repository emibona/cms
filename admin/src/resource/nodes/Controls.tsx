// The controls of a description: dispatch (with its confirmation, form dialog and show-once
// result), create, link and panel. A control shows only for a user who holds one of its needs and
// while its condition holds; the server authorizes every action again.

import {
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref as ReactRef,
} from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Copy, Ellipsis, Plus, type LucideIcon } from "lucide-react";
import { clsx } from "clsx";
import { useAdminRouter } from "../../app/adminRouter";
import { useData } from "../../data/context";
import { AdminError } from "../../data/errors";
import { useSchema } from "../../data/schema";
import { useSession, type SessionData } from "../../data/session";
import type { LeafForm } from "../../form/model";
import { t } from "../../i18n";
import { focusedElement } from "../../lib/focus";
import { AlertDialog } from "../../ui/AlertDialog";
import { Banner } from "../../ui/Banner";
import { Button, buttonClass } from "../../ui/Button";
import { Dialog, type CloseReason } from "../../ui/Dialog";
import { DialogActions } from "../../ui/DialogActions";
import { FIELD } from "../../ui/field";
import { Icon } from "../../ui/Icon";
import { Menu, type MenuItem } from "../../ui/Menu";
import { useToasts } from "../../ui/Toast";
import { VisuallyHidden } from "../../ui/VisuallyHidden";
import { showActionError } from "../errors";
import { holds, memberAt, resolveInput, resolveRef, str, type RefScope } from "../refs";
import { controlLook, type ControlLook } from "../layout";
import { hintOf, holdsPermission, saysNothing, textOf } from "../texts";
import type { ControlJson, FormJson, ResourceJson, SuccessJson } from "../types";
import { widgets } from "../widgets";
import { ResourceForm, type RecordSource } from "./ResourceForm";

/** Whether a control shows, and the reason it is disabled. */
export function controlState(
  control: ControlJson,
  scope: RefScope,
  session: SessionData | null,
  resource: ResourceJson,
): { visible: boolean; reason: string | null } {
  const site = resource.scope === "site" ? (scope.site ?? null) : null;
  const allowed =
    control.needs.length === 0 ||
    control.needs.some((need) => holdsPermission(session, need, site));
  const visible = allowed && (control.visible_when === null || holds(control.visible_when, scope));
  const reason =
    control.disabled_when !== null && holds(control.disabled_when.when, scope)
      ? textOf(control.disabled_when.reason, { ...scope, resource })
      : null;
  return { visible, reason };
}

/** An admin path of a description, with its `{site}` and `{id}` filled in. */
export function adminPath(path: string, site: string | null | undefined, id?: string): string {
  let out = path.replace("{site}", encodeURIComponent(site ?? ""));
  if (id !== undefined) out = out.replace("{id}", encodeURIComponent(id));
  return `/admin${out}`;
}

/** What a control does after its action succeeded, besides the toast. */
export interface SuccessHandlers {
  /** `remove_row`: the row's control succeeded. */
  onRemoveRow?: () => void;
}

/** A show-once result: the value, and the output and input of the action that gave it. */
interface ShowOnce {
  value: string;
  output: unknown;
  input: Readonly<Record<string, unknown>>;
}

/** What a host's owner may ask of it. */
export interface ControlHandle {
  activate(): void;
}

/** The text of the success toast, then what follows it. */
async function succeed(
  success: SuccessJson,
  context: {
    resource: ResourceJson;
    scope: RefScope;
    output: unknown;
    input: Readonly<Record<string, unknown>>;
    toasts: ReturnType<typeof useToasts>;
    navigate: (to: string) => Promise<void>;
    reload: () => Promise<void>;
    handlers: SuccessHandlers;
    schema: ReturnType<typeof useSchema>;
  },
): Promise<void> {
  const { resource, scope } = context;
  if (success.toast !== null) {
    context.toasts.success(
      textOf(success.toast, {
        ...scope,
        input: context.input,
        output: context.output,
        resource,
        schema: context.schema,
      }),
    );
  }
  switch (success.then) {
    case "remove_row":
      if (context.handlers.onRemoveRow === undefined) await context.reload();
      else context.handlers.onRemoveRow();
      return;
    case "to_index":
      await context.navigate(adminPath(resource.paths.index, scope.site));
      return;
    case "to_detail": {
      const key = memberAt(context.output, resource.record_key);
      if (resource.paths.detail !== null && key !== null) {
        await context.navigate(adminPath(resource.paths.detail, scope.site, str(key)));
      } else {
        await context.reload();
      }
      return;
    }
    default:
      await context.reload();
  }
}

/** The form of a dialog, with "Discard changes?" when it closes dirty. */
function FormDialog({
  open,
  title,
  form,
  resource,
  scope,
  input,
  record,
  source,
  idPrefix,
  onClose,
  onDone,
  onError,
  result,
  onOutside,
  finalFocus,
}: {
  open: boolean;
  title: string;
  form: FormJson;
  resource: ResourceJson;
  scope: RefScope;
  input: Readonly<Record<string, unknown>>;
  record?: unknown;
  source?: RecordSource | null;
  idPrefix: string;
  onClose: () => void;
  onDone: (output: unknown, sent: Readonly<Record<string, unknown>>) => void | Promise<void>;
  onError: (error: AdminError) => void;
  /** The show-once view that replaces the form after success. */
  result: ReactNode;
  /** Whether a press outside the show-once view closes it. */
  onOutside: () => boolean;
  /** The button that opened it, wherever that stands now. */
  finalFocus?: (() => HTMLElement | null) | undefined;
}) {
  const formRef = useRef<LeafForm | null>(null);
  const [asking, setAsking] = useState(false);
  const keepRef = useRef<HTMLButtonElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const saving = useRef(false);
  const body = useRef<HTMLDivElement>(null);
  // A form opened from a leaf slot sends the slot's value for the field whose input is the slot's
  // leaf or site input, which it does not render; a form without that field gets neither
  // (admin-resources.md 11.3), since an action input denies unknown members.
  const fixed = Object.fromEntries(
    Object.entries(scope.slot?.fixed ?? {}).filter(([key]) =>
      form.fields.some((field) => field.input === key),
    ),
  );
  const close = () => {
    // Too late to discard, and the action may answer with a value that shows once.
    if (result === null && saving.current) return;
    if (result === null && formRef.current?.dirty === true) {
      lastFocus.current = focusedElement();
      setAsking(true);
      return;
    }
    onClose();
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(next, reason: CloseReason) => {
        if (next || (result !== null && reason === "outside" && !onOutside())) return;
        close();
      }}
      title={title}
      closeButton
      {...(finalFocus === undefined ? {} : { finalFocus: () => finalFocus() ?? true })}
      // The first field, not the close button before it.
      initialFocus={() =>
        body.current?.querySelector<HTMLElement>("input, select, textarea, button") ?? null
      }
      size={
        result === null && form.fields.some((field) => field.widget === "scope_matrix")
          ? "matrix"
          : "md"
      }
    >
      <div ref={body}>
        {result ?? (
          <ResourceForm
            form={form}
            resource={resource}
            scope={scope}
            input={{ ...input, ...fixed }}
            hidden={Object.keys(fixed)}
            record={record}
            source={source ?? null}
            idPrefix={idPrefix}
            onForm={(made) => {
              formRef.current = made;
            }}
            onSaving={(next) => {
              saving.current = next;
            }}
            onDone={onDone}
            onError={onError}
            actions={
              <Button variant="secondary" onClick={close}>
                {t("common.cancel")}
              </Button>
            }
          />
        )}
      </div>
      {/* Inside the dialog, so that closing both returns focus to what opened the form. */}
      <AlertDialog
        open={asking}
        onOpenChange={(next) => {
          if (!next) setAsking(false);
        }}
        title={t("discard.title")}
        initialFocus={keepRef}
        finalFocus={() => lastFocus.current}
      >
        <Button
          ref={keepRef}
          type="button"
          variant="secondary"
          onClick={() => {
            setAsking(false);
          }}
        >
          {t("discard.keep")}
        </Button>
        <Button
          type="button"
          variant="danger"
          onClick={() => {
            setAsking(false);
            onClose();
          }}
        >
          {t("discard.discard")}
        </Button>
      </AlertDialog>
    </Dialog>
  );
}

/** The show-once view of an output member: the text, the read-only field, copy and "Done". */
function ShowOnceView({
  result,
  value,
  scope,
  onCopied,
  onDone,
}: {
  result: NonNullable<ControlJson["result"]>;
  value: string;
  scope: RefScope;
  onCopied: () => void;
  onDone: () => void;
}) {
  const toasts = useToasts();
  const fieldId = useId();
  const field = useRef<HTMLInputElement>(null);
  const copyRef = useRef<HTMLButtonElement>(null);
  // The submit button went with the form.
  useEffect(() => {
    copyRef.current?.focus();
  }, []);
  const hint = result.text === null ? null : hintOf(result.text);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      onCopied();
      if (result.copied !== null) toasts.success(textOf(result.copied, scope));
    } catch {
      field.current?.select();
      toasts.error(t("resource.copyFailed"));
    }
  };
  return (
    <div className="flex flex-col gap-4">
      {result.text === null ? null : (
        <Banner tone="warning" title={textOf(result.text, scope)}>
          {hint ?? undefined}
        </Banner>
      )}
      <div className="flex flex-col gap-[7px]">
        <label htmlFor={fieldId} className="text-base font-medium text-text">
          {textOf(result.label, scope)}
        </label>
        <input
          ref={field}
          id={fieldId}
          readOnly
          value={value}
          onFocus={(event) => {
            event.target.select();
          }}
          className={`${FIELD} h-field w-full font-mono`}
        />
      </div>
      <Button
        ref={copyRef}
        className="w-full"
        onClick={() => {
          void copy();
        }}
      >
        <Icon icon={Copy} name="copy" />
        {textOf(result.copy, scope)}
      </Button>
      <DialogActions>
        <Button variant="primary" onClick={onDone}>
          {textOf(result.done, scope)}
        </Button>
      </DialogActions>
    </div>
  );
}

export interface ControlHostProps {
  control: ControlJson;
  resource: ResourceJson;
  scope: RefScope;
  /** `button`: the control's own button; `hidden`: only its dialogs (a menu item activates it). */
  mode: "button" | "hidden";
  /** The row's title, for the accessible name "{label} {title}" of a row's control. */
  rowTitle?: string | null;
  handlers?: SuccessHandlers;
  /** The record of a detail, and where it comes from. */
  record?: unknown;
  source?: RecordSource | null;
  /** Where the button stands: a screen's header, a part of a detail, or a row. */
  place?: "header" | "part" | "row";
  /** Where the button of a create control shows instead, while its dialogs stay here. */
  createIn?: HTMLElement | null;
  /** The one accented button of the screen. */
  primary?: boolean;
  /** The button of a row covers the row, on a phone. */
  stretched?: boolean;
  handle?: ReactRef<ControlHandle>;
}

/** One control: its button (or menu item's target) and its dialogs. */
export function ControlHost(props: ControlHostProps) {
  const { control, resource, scope } = props;
  const data = useData();
  const router = useAdminRouter();
  const toasts = useToasts();
  const session = useSession();
  const schema = useSchema();
  const busy = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [once, setOnce] = useState<ShowOnce | null>(null);
  const copied = useRef(false);
  // The shown result, for the one dismissal that completes it.
  const onceRef = useRef<ShowOnce | null>(null);
  // Per instance: repeated controls with the same label (one per row) need their own ids.
  const reasonId = useId();
  const [panelOpen, setPanelOpen] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  // The first row takes the empty state away and with it the button there, which may have the
  // focus: it goes on to the button in the header.
  const createIn = props.createIn ?? null;
  const wasIn = useRef(createIn);
  useEffect(() => {
    if (wasIn.current !== null && createIn === null && focusedElement() === null) {
      buttonRef.current?.focus();
    }
    wasIn.current = createIn;
  }, [createIn]);
  const state = controlState(control, scope, session, resource);
  const label = textOf(control.label, { ...scope, resource, schema });
  const textScope = { ...scope, resource, schema };

  const after = (success: SuccessJson, output: unknown, input: Readonly<Record<string, unknown>>) =>
    succeed(success, {
      resource,
      scope,
      output,
      input,
      toasts,
      navigate: (to) => router.navigate(to),
      reload: () => scope.slot?.reload?.() ?? router.ensureReloaded(input),
      handlers: props.handlers ?? {},
      schema,
    });

  const fail = (error: unknown) => {
    const failure =
      error instanceof AdminError ? error : new AdminError("internal", 0, String(error));
    showActionError(failure, control.errors, toasts, textScope);
  };

  /** The action of the control, chosen by the row's value for a `by` control. */
  const action = (): string | null => {
    if (control.by === null) return control.action;
    const value = memberAt(scope.row, control.by.member);
    return value === null ? null : (control.by.actions[str(value)] ?? null);
  };

  /** The control's input; a `by` control sends, of its members named like a `by` value, only the chosen one's. */
  const input = (): Record<string, unknown> => {
    const out = resolveInput(control.input, scope);
    if (control.by === null) return out;
    const chosen = str(memberAt(scope.row, control.by.member));
    const others = Object.keys(control.by.actions).filter((value) => value !== chosen);
    return Object.fromEntries(Object.entries(out).filter(([key]) => !others.includes(key)));
  };

  const dispatch = async () => {
    const name = action();
    if (name === null || busy.current) return;
    busy.current = true;
    const sent = input();
    try {
      const output = await data.dispatchByName(name, sent);
      await after(control.success, output, sent);
    } catch (error) {
      fail(error);
    } finally {
      busy.current = false;
    }
  };

  const activate = () => {
    if (state.reason !== null) return;
    switch (control.kind) {
      case "dispatch":
        if (control.form !== null) setFormOpen(true);
        else if (control.confirm !== null) setConfirming(true);
        else void dispatch();
        return;
      case "create":
        if (resource.create === null) return;
        if (resource.create.layout === "page" && resource.paths.create !== null) {
          void router.navigate(adminPath(resource.paths.create, scope.site));
        } else {
          setFormOpen(true);
        }
        return;
      case "link": {
        const to = control.to;
        if (to === null) return;
        if ("resource" in to) {
          const target = resource.handle === to.resource ? resource : null;
          const query = new URLSearchParams();
          for (const [key, value] of Object.entries(resolveInput(to.query, scope))) {
            query.set(key, str(value));
          }
          const path = target?.paths.index ?? pathOfHandle(to.resource);
          const search = query.toString();
          void router.navigate(
            `${adminPath(path, scope.site)}${search === "" ? "" : `?${search}`}`,
          );
        } else {
          const leaf = resolveRef(to.leaf, scope);
          const site = resolveRef(to.site, scope);
          if (typeof leaf === "string" && typeof site === "string") {
            void router.navigate(`/admin/sites/${site}/leaves/${leaf}`);
          }
        }
        return;
      }
      case "panel":
        setPanelOpen(true);
        return;
      default:
        return;
    }
  };

  /**
   * Closes the form dialog. After a show-once result, every way out ("Done", Escape, a press
   * outside) drops the value and runs the success step once; before it, nothing runs.
   */
  const dismiss = () => {
    const shown = onceRef.current;
    onceRef.current = null;
    copied.current = false;
    setOnce(null);
    setFormOpen(false);
    if (shown !== null) void after(control.success, shown.output, shown.input);
  };

  useImperativeHandle(props.handle, () => ({ activate }));

  if (!state.visible) return null;
  const known = ["dispatch", "create", "link", "panel"].includes(control.kind);
  const form = control.kind === "create" ? resource.create : control.form;
  const formTitle = form === null || form.title === null ? label : textOf(form.title, textScope);
  const accessibleName =
    props.rowTitle === undefined || props.rowTitle === null
      ? undefined
      : t("resource.control", { label, title: props.rowTitle });
  const danger = control.confirm?.danger === true;
  const place = props.place ?? "header";
  const look = controlLook(control);
  // A control that creates a record: the create control, or a dispatch with a create form.
  const creates =
    control.kind === "create" || (control.kind === "dispatch" && control.form?.mode === "create");
  const button = (
    <ControlButton
      control={control}
      look={look}
      place={place}
      primary={props.primary === true || (creates && place === "header")}
      creates={creates && place !== "row"}
      stretched={props.stretched === true}
      label={label}
      name={accessibleName}
      reasonId={state.reason === null ? undefined : reasonId}
      onClick={activate}
      buttonRef={buttonRef}
    />
  );
  return (
    <>
      {props.mode === "button" ? (
        known ? (
          creates && createIn !== null ? (
            createPortal(button, createIn)
          ) : (
            button
          )
        ) : (
          <span>{t("resource.unsupported")}</span>
        )
      ) : null}
      {state.reason === null ? null : place === "part" && props.mode === "button" ? (
        <p id={reasonId} className="text-sm text-muted">
          {state.reason}
        </p>
      ) : (
        <VisuallyHidden id={reasonId}>{state.reason}</VisuallyHidden>
      )}
      {control.confirm === null ? null : (
        <AlertDialog
          open={confirming}
          onOpenChange={(next) => {
            if (!next) setConfirming(false);
          }}
          title={textOf(control.confirm.title, textScope)}
          closeButton
          {...(control.confirm.text === null || saysNothing(control.confirm.text, textScope)
            ? {}
            : { description: textOf(control.confirm.text, textScope) })}
          initialFocus={danger ? cancelRef : confirmRef}
        >
          <Button
            ref={cancelRef}
            type="button"
            variant="secondary"
            onClick={() => {
              setConfirming(false);
            }}
          >
            {t("common.cancel")}
          </Button>
          <Button
            ref={confirmRef}
            type="button"
            variant={danger ? "danger" : "primary"}
            data-danger={danger ? "true" : undefined}
            onClick={() => {
              setConfirming(false);
              void dispatch();
            }}
          >
            {textOf(control.confirm.confirm, textScope)}
          </Button>
        </AlertDialog>
      )}
      {form === null || !formOpen ? null : (
        <FormDialog
          open={formOpen}
          title={
            (once === null || control.result === null ? null : onceTitle(control.result)) ??
            formTitle
          }
          form={form}
          resource={resource}
          scope={scope}
          input={control.kind === "create" ? resolveInput(control.input, scope) : input()}
          record={form.mode === "update" ? (scope.row ?? scope.record) : undefined}
          source={props.source ?? null}
          idPrefix={`${reasonId}-`}
          onClose={dismiss}
          onDone={async (output, sent) => {
            const member = control.result?.member;
            const value = member === undefined ? null : memberAt(output, member);
            if (control.result !== null && value !== null) {
              const shown = { value: str(value), output, input: sent };
              onceRef.current = shown;
              setOnce(shown);
              return;
            }
            setFormOpen(false);
            await after(control.kind === "create" ? form.success : control.success, output, sent);
          }}
          onError={fail}
          result={
            once === null || control.result === null ? null : (
              <ShowOnceView
                onCopied={() => {
                  copied.current = true;
                }}
                result={control.result}
                value={once.value}
                scope={textScope}
                onDone={dismiss}
              />
            )
          }
          // The value never shows again, so a press beside the dialog does not lose it.
          onOutside={() => copied.current}
          finalFocus={props.createIn === undefined ? undefined : () => buttonRef.current}
        />
      )}
      {control.kind === "panel" && control.widget === "audit_entry" && panelOpen ? (
        <widgets.audit_entry.Panel
          seq={memberAt(scope.row, resource.record_key)}
          open={panelOpen}
          onOpenChange={setPanelOpen}
        />
      ) : null}
    </>
  );
}

/** The title of a core show-once view, such as "Copy your token"; else the form's stays. */
function onceTitle(result: NonNullable<ControlJson["result"]>): string | null {
  return "key" in result.label && result.label.key === "tokens.token"
    ? t("tokens.copyTitle")
    : null;
}

/** The button of a control, in the look of its place. */
function ControlButton({
  control,
  look,
  place,
  primary,
  creates,
  stretched,
  label,
  name,
  reasonId,
  onClick,
  buttonRef,
}: {
  control: ControlJson;
  look: ControlLook;
  place: "header" | "part" | "row";
  primary: boolean;
  creates: boolean;
  stretched: boolean;
  label: string;
  /** The accessible name, where it says more than the label. */
  name: string | undefined;
  reasonId: string | undefined;
  onClick: () => void;
  buttonRef?: ReactRef<HTMLButtonElement>;
}) {
  const row = place === "row";
  const panel = control.kind === "panel";
  const iconOnly = row && (panel || look.iconOnly);
  const icon: LucideIcon | null = panel
    ? ChevronRight
    : creates
      ? Plus
      : row && !look.iconOnly && look.danger
        ? null
        : look.icon;
  return (
    <Button
      ref={buttonRef}
      // A row's controls are ghost buttons; the primary action of a screen is its only accent.
      variant={row ? "ghost" : primary ? "primary" : "secondary"}
      {...(row ? { "data-row-control": "" } : {})}
      className={clsx(
        row && "text-sm",
        iconOnly && "w-control px-0!",
        // The hover of a disabled button stays grey.
        look.danger && !iconOnly && "not-aria-disabled:text-danger",
        stretched && "static! after:absolute after:inset-0",
      )}
      aria-label={name}
      title={iconOnly ? label : undefined}
      aria-disabled={reasonId === undefined ? undefined : "true"}
      aria-describedby={reasonId}
      onClick={onClick}
    >
      {icon === null ? null : <Icon icon={icon} name={panel ? "chevron-right" : "control"} />}
      {iconOnly ? null : label}
    </Button>
  );
}

/** The index path of a resource known only by its handle: a core one's or an extension's. */
function pathOfHandle(handle: string): string {
  const dot = handle.indexOf(".");
  return dot === -1 ? `/${handle}` : `/${handle.slice(0, dot)}/${handle.slice(dot + 1)}`;
}

/** Controls as one menu button; their dialogs stand beside it, so they outlive the menu. */
export function ControlMenu({
  controls,
  label,
  title,
  menuId,
  button = null,
  ...host
}: {
  controls: readonly ControlJson[];
  /** The accessible name of the menu button. */
  label: string;
  /** The heading of the menu as a sheet, on a phone. */
  title: string;
  menuId: string;
  /** The row's title: the one control shows as its own button, with this in its name. */
  button?: string | null;
} & Pick<ControlHostProps, "resource" | "scope" | "handlers" | "record" | "source">) {
  const session = useSession();
  const schema = useSchema();
  const handles = useRef<(ControlHandle | null)[]>([]);
  const { resource, scope } = host;
  const [only] = controls;
  const labelOf = (control: ControlJson) => textOf(control.label, { ...scope, resource, schema });
  return (
    <>
      {button !== null && only !== undefined ? (
        <ControlButton
          control={only}
          look={controlLook(only)}
          place="row"
          primary={false}
          creates={false}
          stretched={false}
          label={labelOf(only)}
          name={t("resource.control", { label: labelOf(only), title: button })}
          reasonId={undefined}
          onClick={() => {
            handles.current[0]?.activate();
          }}
        />
      ) : (
        <Menu
          label={label}
          triggerId={menuId}
          triggerClassName={buttonClass(
            "ghost",
            "w-control px-0! data-popup-open:bg-surface-sunken",
          )}
          trigger={<Icon icon={Ellipsis} name="more" size={20} />}
          sheetTitle={title}
          items={controls.map((control, index): MenuItem => {
            const state = controlState(control, scope, session, resource);
            const look = controlLook(control);
            return {
              label: labelOf(control),
              ...(look.icon === null ? {} : { icon: look.icon }),
              danger: look.danger,
              disabled: state.reason !== null,
              ...(state.reason === null ? {} : { description: state.reason }),
              onSelect: () => {
                handles.current[index]?.activate();
              },
            };
          })}
        />
      )}
      {controls.map((control, index) => (
        <ControlHost
          key={index}
          {...host}
          control={control}
          mode="hidden"
          handle={(handle: ControlHandle | null) => {
            handles.current[index] = handle;
          }}
        />
      ))}
    </>
  );
}

/** The controls of a row the user may see. */
export function visibleControls(
  controls: readonly ControlJson[],
  scope: RefScope,
  session: SessionData | null,
  resource: ResourceJson,
): ControlJson[] {
  return controls.filter((control) => controlState(control, scope, session, resource).visible);
}

/** The controls of one row: one button, or a menu "Actions for {title}" for several. */
export function RowControls({
  controls,
  resource,
  scope,
  rowTitle,
  handlers,
  menuId,
  source = null,
  compact = false,
}: {
  controls: readonly ControlJson[];
  resource: ResourceJson;
  scope: RefScope;
  rowTitle: string;
  handlers?: SuccessHandlers;
  /** The DOM id of the menu button of a row with several controls. */
  menuId: string;
  /** Where an update form reads the row's record again after a conflict. */
  source?: RecordSource | null;
  /** The row is one of a phone: a control may stand in a menu, and a panel opens from the row. */
  compact?: boolean;
}) {
  const visible = visibleControls(controls, scope, useSession(), resource);
  const [only] = visible;
  if (only === undefined) return null;
  const host = { resource, scope, source, ...(handlers === undefined ? {} : { handlers }) };
  const { menu } = controlLook(only);
  if (visible.length === 1 && !menu) {
    return (
      <ControlHost
        {...host}
        control={only}
        mode="button"
        place="row"
        rowTitle={rowTitle}
        stretched={compact && only.kind === "panel"}
      />
    );
  }
  return (
    <ControlMenu
      {...host}
      controls={visible}
      label={t("tree.actionsFor", { title: rowTitle })}
      title={rowTitle}
      menuId={menuId}
      // One control that is a button or a menu by the width: its dialog stays either way.
      button={visible.length === 1 && !compact ? rowTitle : null}
    />
  );
}

/** The controls of a header, in the order of the description. */
export function HeaderControls({
  controls,
  resource,
  scope,
  place = "header",
  createIn = null,
}: {
  controls: readonly ControlJson[];
  resource: ResourceJson;
  scope: RefScope;
  /** `part` for the header of a table that is only a part of its screen. */
  place?: "header" | "part";
  /** Shows the button of the create control there instead. */
  createIn?: HTMLElement | null;
}) {
  if (controls.length === 0) return null;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 empty:hidden">
      {controls.map((control, index) => (
        <ControlHost
          key={index}
          control={control}
          resource={resource}
          scope={scope}
          mode="button"
          place={place}
          createIn={createIn}
        />
      ))}
    </div>
  );
}
