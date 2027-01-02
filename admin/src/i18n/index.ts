// The admin's translations: the only way to get text. The server composes the complete texts of each
// language the site offers; only those of the active one are loaded, the others on a switch.

import { IntlMessageFormat } from "intl-messageformat";
import { useSyncExternalStore } from "react";
import { fetchJson } from "../data/transport";
import type english from "./locales/en.json";

/** Every key of the English texts. */
export type MessageKey = keyof typeof english;
/** A BCP 47 tag, such as `en` or `nl-BE`. */
export type Language = string;
export type Messages = Readonly<Record<MessageKey, string>>;
export type MessageArgs = Readonly<Record<string, string | number | Date>>;

/** A language the site offers, with the URL of its texts. */
export interface OfferedLanguage {
  tag: Language;
  texts: string;
}

let offered: readonly OfferedLanguage[] = [];
let language: Language = "en";
let messages: Messages | null = null;
const loaded = new Map<Language, Messages>();
const formats = new Map<string, IntlMessageFormat>();
const plainFormats = new Map<string, IntlMessageFormat>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** Sets the languages the site offers, in its order: `languages` of the boot payload. */
export function setLanguages(languages: readonly OfferedLanguage[]): void {
  offered = languages;
}

/** The languages the site offers, in its order. */
export function offeredLanguages(): readonly Language[] {
  return offered.map(({ tag }) => tag);
}

/** The `Intl` locale of the active language: its tag, and `en-GB` for plain English. */
export function locale(): string {
  return language === "en" ? "en-GB" : language;
}

/** The name of a language in itself, with a capital: "English", "Nederlands". */
export function languageName(tag: Language): string {
  const name = new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
  return name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
}

/** Makes `texts` the active texts, those of `lang`. */
export function setMessages(lang: Language, texts: Messages): void {
  language = lang;
  messages = texts;
  loaded.set(lang, texts);
  formats.clear();
  plainFormats.clear();
  notify();
}

/** The texts of `lang`, fetched once. */
async function textsOf(lang: Language): Promise<Messages> {
  let texts = loaded.get(lang);
  if (texts === undefined) {
    const url = offered.find(({ tag }) => tag === lang)?.texts;
    if (url === undefined) throw new Error(`The admin does not offer the language ${lang}.`);
    texts = (await fetchJson(url)) as Messages;
  }
  return texts;
}

/** The number of the last `setLanguage` call. */
let lastSwitch = 0;
const switches = new Set<() => Promise<void>>();

/** Runs `hook` after every later `setLanguage`, which waits for it; returns its removal. */
export function afterLanguageSwitch(hook: () => Promise<void>): () => void {
  switches.add(hook);
  return () => {
    switches.delete(hook);
  };
}

/**
 * Applies a language without a reload: loads its texts, makes them active, sets `<html lang>`, then
 * runs the hooks of `afterLanguageSwitch` (the texts the server resolves in the language). A later
 * call wins: an earlier one whose texts arrive after it changes nothing.
 */
export async function setLanguage(lang: Language): Promise<void> {
  lastSwitch += 1;
  const own = lastSwitch;
  const texts = await textsOf(lang);
  if (own !== lastSwitch) return;
  setMessages(lang, texts);
  if (typeof document !== "undefined") document.documentElement.lang = lang;
  await Promise.all([...switches].map((hook) => hook()));
}

/** The active language. */
export function currentLanguage(): Language {
  return language;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The active language; a component that calls it renders again when the language changes. `App`
 * calls it for the whole tree, and every component wrapped in `memo` calls it itself
 * (admin-architecture.md 9.5).
 */
export function useLanguage(): Language {
  return useSyncExternalStore(subscribe, currentLanguage, currentLanguage);
}

/**
 * The keys whose arguments embed a schema label mid-sentence, with the arguments `inlineLabel`
 * applies to.
 */
const INLINE_ARGS: Readonly<Partial<Record<string, readonly string[]>>> = {
  "list.add": ["type"],
  "leaf.create.title": ["type"],
  "list.empty": ["plural"],
  "list.emptyText": ["type"],
  "list.filteredEmpty": ["plural"],
  "list.filterAll": ["plural"],
  "relation.choose": ["label"],
  "relation.add": ["label"],
  "relation.createNew": ["type"],
  "relation.createDraft": ["type"],
  "relation.searchIn": ["plural"],
  "field.select": ["label"],
  "blocks.addType": ["label"],
  "blocks.min": ["plural"],
  "resource.conflict.title": ["type"],
  "resource.slot.count": ["singular", "plural"],
  "resource.slot.separate": ["plural"],
};

/** The languages that write a noun with a capital: German and Luxembourgish. */
const CAPITAL_NOUNS: ReadonlySet<string> = new Set(["de", "lb"]);

/**
 * A schema label as it reads mid-sentence: unchanged when the message starts with the argument or
 * the label's second character is upper case ("SEO", "OG image"), or in a language that writes its
 * nouns with a capital; otherwise with its first character lower-cased.
 */
export function inlineLabel(label: string, message: string, arg: string): string {
  if (message.startsWith(`{${arg}}`) || CAPITAL_NOUNS.has(language.split("-")[0] ?? "")) {
    return label;
  }
  const second = label.charAt(1);
  if (second !== "" && second === second.toUpperCase() && second !== second.toLowerCase()) {
    return label;
  }
  return label.charAt(0).toLocaleLowerCase(language) + label.slice(1);
}

function formatted(key: string, source: string, args?: MessageArgs): string {
  let format = formats.get(key);
  if (format === undefined) {
    format = new IntlMessageFormat(source, locale());
    formats.set(key, format);
  }
  return String(format.format(args));
}

/** The text of `key` in the active language, with `args` filled in. */
export function t(key: MessageKey, args?: MessageArgs): string {
  const source = messages?.[key] ?? key;
  const inline = INLINE_ARGS[key];
  if (args === undefined || inline === undefined) return formatted(key, source, args);
  const values: Record<string, string | number | Date> = { ...args };
  for (const name of inline) {
    const value = values[name];
    if (typeof value === "string") values[name] = inlineLabel(value, source, name);
  }
  return formatted(key, source, values);
}

/** Whether the active texts hold `key`. */
export function hasKey(key: string): key is MessageKey {
  return messages !== null && Object.hasOwn(messages, key);
}

/** The families of wire values the server sends, each with the values of `ENUMS`. */
export type EnumFamily =
  | "status"
  | "audit.action"
  | "revision.event"
  | "source"
  | "leafAction"
  | "capability"
  | "userStatus"
  | "redirect.origin"
  | "redirect.type"
  | "asset.type"
  | "trash.kind"
  | "theme"
  | "panel.kind"
  | "error.kind";

/** A wire value in camel case, with dots and underscores as word breaks: `restored_from_trash` → `restoredFromTrash`. */
export function camelCase(value: string): string {
  return value
    .split(/[._]/)
    .filter((part) => part !== "")
    .map((part, index) => (index === 0 ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join("");
}

/** The key of a wire value of a family: `${family}.${camelCase(value)}`. */
export function enumKey(family: EnumFamily, value: string): string {
  return `${family}.${camelCase(value)}`;
}

/** The text of a wire value the server sends; of an admin language, its name in itself. */
export function tEnum(family: EnumFamily | "language", value: string): string {
  if (family === "language") return languageName(value);
  const key = enumKey(family, value);
  return hasKey(key) ? t(key) : value;
}

/** The texts of the message keys the registered extensions declare, in the admin language. */
let extensionMessages: Readonly<Record<string, { key?: unknown; text?: unknown }>> = {};

/** Sets the texts of the extensions' message keys: `labels.messages` of `resource_describe`. */
export function setExtensionMessages(
  texts: Readonly<Record<string, { key?: unknown; text?: unknown }>>,
): void {
  extensionMessages = texts;
}

/**
 * Formats an ICU text as plain text (`ignoreTag: true` so HTML-like tags such as `<b>` stay plain
 * text instead of being parsed as rich text tags). Falls back to `source` if formatting fails.
 */
export function formatPlainText(
  source: string,
  args?: Readonly<Record<string, string | number>>,
): string {
  const cacheKey = `${language}\u0000${source}`;
  let format = plainFormats.get(cacheKey);
  try {
    if (format === undefined) {
      format = new IntlMessageFormat(source, locale(), undefined, {
        ignoreTag: true,
      });
      plainFormats.set(cacheKey, format);
    }
    return String(format.format(args));
  } catch {
    return source;
  }
}

/**
 * The text of a message key the server sends: a core key, else an extension's registered message;
 * an unknown key reads as `validation.invalid`.
 */
export function tMessage(key: string, args?: Readonly<Record<string, string | number>>): string {
  if (hasKey(key)) return t(key, args);
  const text = extensionMessages[key]?.text;
  if (typeof text !== "string") return t("validation.invalid");
  return args === undefined ? text : formatPlainText(text, args);
}
