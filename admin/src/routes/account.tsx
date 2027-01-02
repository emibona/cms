import { Globe, Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useState, type SubmitEvent } from "react";
import { ActionBar } from "../app/ActionBar";
import { checkPair, PASSWORD_MIN, problemOn } from "../app/auth";
import { ScreenHeading } from "../app/ScreenHeading";
import { useData } from "../data/context";
import { AdminError, actionErrorEffect, retryAfterSeconds } from "../data/errors";
import { useSession, useSessionStore } from "../data/session";
import { languageName, offeredLanguages, setLanguage, t, tEnum, type Language } from "../i18n";
import { Part } from "../resource/nodes/Part";
import { Avatar } from "../ui/Avatar";
import { Button } from "../ui/Button";
import { RadioGroup } from "../ui/RadioGroup";
import { Select } from "../ui/Select";
import { PasswordInput, TextInput } from "../ui/TextInput";
import { applyTheme, type ThemeSetting } from "../ui/theme";
import { useToasts, type Toasts } from "../ui/Toast";

const THEMES: readonly ThemeSetting[] = ["system", "light", "dark"];
const THEME_ICONS: Readonly<Record<ThemeSetting, LucideIcon>> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

/** The toast of an action that failed, by its error kind; never a success. */
function failureToast(toasts: Toasts, failure: unknown): void {
  const error =
    failure instanceof AdminError ? failure : new AdminError("internal", 0, String(failure));
  switch (actionErrorEffect(error.kind)) {
    case "denied":
      toasts.error(t("error.actionDenied"));
      break;
    case "rate_limited":
      toasts.error(t("error.rateLimited", { seconds: retryAfterSeconds(error) ?? 0 }));
      break;
    default:
      toasts.error(t("error.actionFailed"));
  }
}

/** The view `account`: the user's own profile, admin language, theme and password. */
export default function View() {
  const data = useData();
  const store = useSessionStore();
  const session = useSession();
  const toasts = useToasts();
  const title = t("account.title");
  const user = session?.user ?? null;

  const [name, setName] = useState(user?.name ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [language, setLanguageValue] = useState<Language>(user?.admin_language ?? "en");
  const [theme, setTheme] = useState<ThemeSetting>(user?.theme ?? "system");
  const [passwords, setPasswords] = useState({ current: "", next: "", confirm: "" });
  const [passwordErrors, setPasswordErrors] = useState<{
    current: string | null;
    next: string | null;
    confirm: string | null;
  }>({ current: null, next: null, confirm: null });
  const [changingPassword, setChangingPassword] = useState(false);

  const refresh = () => store?.refresh(data) ?? Promise.resolve();

  const saveProfile = async (event: SubmitEvent) => {
    event.preventDefault();
    if (savingName) return;
    setSavingName(true);
    setNameError(null);
    try {
      await data.dispatch("account_update", { name });
      await refresh();
      toasts.success(t("toast.saved"));
    } catch (failure) {
      const problem = problemOn(failure, "name");
      if (problem === null) failureToast(toasts, failure);
      else setNameError(problem);
    } finally {
      setSavingName(false);
    }
  };

  const chooseLanguage = async (next: Language) => {
    const previous = language;
    setLanguageValue(next);
    try {
      await data.dispatch("account_update", { admin_language: next });
      await setLanguage(next);
      await refresh();
      toasts.success(t("account.saved"));
    } catch (failure) {
      setLanguageValue(previous);
      failureToast(toasts, failure);
    }
  };

  const chooseTheme = async (next: ThemeSetting) => {
    const previous = theme;
    setTheme(next);
    applyTheme(next);
    try {
      await data.dispatch("account_update", { theme: next });
      await refresh();
      toasts.success(t("account.saved"));
    } catch (failure) {
      setTheme(previous);
      applyTheme(previous);
      failureToast(toasts, failure);
    }
  };

  const changePassword = async (event: SubmitEvent) => {
    event.preventDefault();
    if (changingPassword) return;
    const pair = checkPair(passwords.next, passwords.confirm);
    setPasswordErrors({ current: null, next: pair.password, confirm: pair.confirm });
    if (pair.password !== null || pair.confirm !== null) return;
    setChangingPassword(true);
    try {
      await data.dispatch("password_change", {
        current_password: passwords.current,
        new_password: passwords.next,
      });
      setPasswords({ current: "", next: "", confirm: "" });
      await refresh();
      toasts.success(t("account.passwordChanged"));
    } catch (failure) {
      const current = problemOn(failure, "current_password");
      const next = problemOn(failure, "new_password");
      if (current === null && next === null) failureToast(toasts, failure);
      else setPasswordErrors({ current, next, confirm: null });
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div>
      <ActionBar>
        <ScreenHeading title={title} />
      </ActionBar>
      <div>
        <Part
          heading={t("account.profile")}
          headingId="account-profile"
          hint={t("account.profileHint")}
        >
          <div className="flex min-w-0 items-center gap-3 wrap-anywhere">
            <Avatar name={user?.name ?? ""} current large />
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-base font-medium text-text">{user?.name}</span>
              <span className="text-sm text-muted">{user?.email}</span>
            </div>
          </div>
          <form className="flex flex-col gap-4" onSubmit={(event) => void saveProfile(event)}>
            <TextInput
              label={t("account.name")}
              marked
              aria-required="true"
              name="name"
              autoComplete="name"
              value={name}
              error={nameError}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
            <Button type="submit" variant="primary" busy={savingName} className="self-start">
              {t("account.saveProfile")}
            </Button>
          </form>
        </Part>
        <Part
          heading={t("account.preferences")}
          headingId="account-preferences"
          hint={t("account.preferencesHint")}
        >
          <Select
            label={t("account.language")}
            icon={Globe}
            value={language}
            options={offeredLanguages().map((value) => ({ value, label: languageName(value) }))}
            onValueChange={(next) => {
              if (next !== language) void chooseLanguage(next);
            }}
          />
          <RadioGroup
            variant="segmented"
            labelled
            label={t("account.theme")}
            value={theme}
            options={THEMES.map((value) => ({
              value,
              label: tEnum("theme", value),
              icon: THEME_ICONS[value],
            }))}
            onValueChange={(next) => {
              if (next !== theme) void chooseTheme(next);
            }}
          />
        </Part>
        <Part
          heading={t("account.password")}
          headingId="account-password"
          hint={t("account.passwordHint")}
        >
          <form className="flex flex-col gap-4" onSubmit={(event) => void changePassword(event)}>
            <PasswordInput
              label={t("account.currentPassword")}
              name="current-password"
              autoComplete="current-password"
              value={passwords.current}
              error={passwordErrors.current}
              onChange={(event) => {
                setPasswords({ ...passwords, current: event.target.value });
              }}
            />
            <div className="grid gap-4 md:grid-cols-2">
              <PasswordInput
                label={t("account.newPassword")}
                hint={t("auth.passwordTooShort", { min: PASSWORD_MIN })}
                name="new-password"
                autoComplete="new-password"
                value={passwords.next}
                error={passwordErrors.next}
                onChange={(event) => {
                  setPasswords({ ...passwords, next: event.target.value });
                }}
              />
              <PasswordInput
                label={t("account.confirmPassword")}
                name="confirm-password"
                autoComplete="new-password"
                value={passwords.confirm}
                error={passwordErrors.confirm}
                onChange={(event) => {
                  setPasswords({ ...passwords, confirm: event.target.value });
                }}
              />
            </div>
            <Button type="submit" busy={changingPassword} className="self-start">
              {t("account.changePassword")}
            </Button>
          </form>
        </Part>
      </div>
    </div>
  );
}
