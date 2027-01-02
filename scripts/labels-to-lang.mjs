#!/usr/bin/env node
// Converts the labels of a site or an extension to one source text in the code, with the
// translations in `lang/<language>.json`:
//
//     node labels-to-lang.mjs <site directory>
//
// It rewrites every `.rs` file under `src/`, and leaves and prints each place it cannot read with
// certainty. It exits 1 when it printed any, else 0. Running it again changes nothing. It needs
// Node only, no packages.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { argv, exit, stderr, stdout } from "node:process";
import { pathToFileURL } from "node:url";

/** The tokens of a Rust file, without comments and white space. */
export function tokenize(source) {
  const tokens = [];
  const push = (type, start, end, value) => tokens.push({ type, start, end, value });
  let at = 0;
  while (at < source.length) {
    const rest = source.slice(at, at + 2);
    const character = source[at];
    if (/\s/.test(character)) {
      at += 1;
    } else if (rest === "//") {
      const end = source.indexOf("\n", at);
      at = end === -1 ? source.length : end;
    } else if (rest === "/*") {
      let depth = 1;
      at += 2;
      while (at < source.length && depth > 0) {
        const pair = source.slice(at, at + 2);
        if (pair === "/*") depth += 1;
        if (pair === "*/") depth -= 1;
        at += pair === "/*" || pair === "*/" ? 2 : 1;
      }
    } else if (character === '"') {
      const end = closingQuote(source, at);
      push("string", at, end, unescape(source.slice(at + 1, end - 1)));
      at = end;
    } else if (/[A-Za-z_]/.test(character)) {
      const raw = /^b?r(#*)"/.exec(source.slice(at, at + 260));
      if (raw) {
        const close = `"${raw[1]}`;
        const from = at + raw[0].length;
        const until = source.indexOf(close, from);
        const end = until === -1 ? source.length : until + close.length;
        push(raw[0][0] === "b" ? "other" : "string", at, end, source.slice(from, until));
        at = end;
      } else if (/^[bc]"/.test(rest)) {
        const end = closingQuote(source, at + 1);
        push("other", at, end, null);
        at = end;
      } else {
        const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(at))[0];
        push("ident", at, at + word.length, word);
        at += word.length;
      }
    } else if (character === "'") {
      const literal = /^'(?:\\(?:u\{[^}]*\}|x..|.)|[^\\'])'/u.exec(source.slice(at, at + 16));
      const length = literal ? literal[0].length : 1;
      push("other", at, at + length, literal ? null : "'");
      at += length;
    } else {
      push("punct", at, at + 1, character);
      at += 1;
    }
  }
  return tokens;
}

function closingQuote(source, open) {
  let at = open + 1;
  while (at < source.length && source[at] !== '"') at += source[at] === "\\" ? 2 : 1;
  return Math.min(at + 1, source.length);
}

/** The text of a string literal's inside. */
function unescape(inside) {
  const simple = { n: "\n", r: "\r", t: "\t", 0: "\0", "\\": "\\", "'": "'", '"': '"' };
  return inside.replace(
    /\\(?:\r?\n\s*|u\{([0-9a-fA-F_]+)\}|x([0-9a-fA-F]{2})|(.))/gs,
    (_, unicode, hex, character) => {
      if (unicode) return String.fromCodePoint(Number.parseInt(unicode.replaceAll("_", ""), 16));
      if (hex) return String.fromCharCode(Number.parseInt(hex, 16));
      return character === undefined ? "" : (simple[character] ?? character);
    },
  );
}

/** The types of `oxleaf::admin::resource` whose functions take a text. */
const TEXT_TYPES = new Set(
  "Resource Table Column Filter Form FormField Control Confirm ShowOnce Success LeafSlot Text".split(
    " ",
  ),
);

/** The methods of those types that take a text. */
const TEXT_METHODS = new Set(
  (
    "singular search intro empty filtered_empty caption null_text tone with_badge dialog submit tab " +
    "help label error disabled_when text confirm_label copy copied done"
  ).split(" "),
);

/** The languages besides English that Oxleaf has the admin's own texts for. */
const SHIPPED = ["nl"];

const CLOSING = { "(": ")", "[": "]", "{": "}" };

/** The index of the token that closes the bracket at `open`. */
function closing(tokens, open) {
  let depth = 0;
  for (let at = open; at < tokens.length; at += 1) {
    if (tokens[at].type !== "punct") continue;
    if (tokens[at].value in CLOSING) depth += 1;
    else if (")]}".includes(tokens[at].value)) {
      depth -= 1;
      if (depth === 0) return at;
    }
  }
  return tokens.length - 1;
}

/** The comma-separated items of the bracket at `open`, each a list of tokens. */
function items(tokens, open) {
  const end = closing(tokens, open);
  const found = [[]];
  for (let at = open + 1; at < end; at += 1) {
    if (isPunct(tokens[at], ",")) {
      found.push([]);
      continue;
    }
    const last =
      tokens[at].type === "punct" && tokens[at].value in CLOSING ? closing(tokens, at) : at;
    found.at(-1).push(...tokens.slice(at, last + 1));
    at = last;
  }
  return found.filter((item) => item.length > 0);
}

const isPunct = (token, value) => token?.type === "punct" && token.value === value;
const isIdent = (token, value) => token?.type === "ident" && token.value === value;

/** Converts one file: its new source, the translations it held and the places it left alone. */
export function convertSource(source) {
  const tokens = tokenize(source);
  const edits = [];
  const translations = [];
  const problems = [];
  const text = (token) => source.slice(token.start, token.end);
  const problem = (token, message) =>
    problems.push({ line: source.slice(0, token.start).split("\n").length, message });
  const replace = (start, end, value) => edits.push({ start, end, value });

  /** `[language token, string token]` pairs to the source text's literal; `null` when unreadable. */
  const sourceText = (at, pairs) => {
    const english = pairs.filter(([language]) => language === "en").at(-1)?.[1];
    if (!english) {
      problem(at, "a label without an `en` text");
      return null;
    }
    for (const [language, token] of pairs) {
      if (language !== "en") {
        translations.push({ language, text: english.value, value: token.value, at });
      }
    }
    return text(english);
  };

  /** The `language = "text"` pairs of the bracket at `open`; `null` when it holds anything else. */
  const attributePairs = (open) => {
    const pairs = [];
    for (const item of items(tokens, open)) {
      const [language, equals, value, ...more] = item;
      const readable =
        language.type === "ident" && isPunct(equals, "=") && value?.type === "string";
      if (!readable || more.length > 0) {
        problem(tokens[open], "a label whose text is not a string literal");
        return null;
      }
      pairs.push([language.value, value]);
    }
    return pairs;
  };

  const attribute = (at) => {
    const name = tokens[at + 2];
    const open = at + 3;
    if (name?.type !== "ident" || !isPunct(tokens[open], "(")) return;
    if (["label", "label_plural", "help"].includes(name.value)) {
      if (tokens[open + 1]?.type !== "ident") return;
      const pairs = attributePairs(open);
      const literal = pairs && sourceText(name, pairs);
      if (literal) replace(tokens[open].end, tokens[closing(tokens, open)].start, literal);
    } else if (["tabs", "picker"].includes(name.value)) {
      for (let item = open + 1; item < closing(tokens, open); item += 1) {
        if (tokens[item].type === "ident" && isPunct(tokens[item + 1], "(")) {
          const end = closing(tokens, item + 1);
          const pairs = attributePairs(item + 1);
          const literal = pairs && sourceText(tokens[item], pairs);
          if (literal) replace(tokens[item + 1].start, tokens[end].end, ` = ${literal}`);
          item = end;
        }
      }
    }
  };

  /** `Label::new("…").with("nl", "…")` from its `Label`; the index of its last token. */
  const label = (at) => {
    const open = at + 4;
    const [english, ...others] = items(tokens, open);
    let end = closing(tokens, open);
    const pairs = [];
    let readable = others.length === 0 && english?.length === 1 && english[0].type === "string";
    if (readable) pairs.push(["en", english[0]]);
    while (
      isPunct(tokens[end + 1], ".") &&
      isIdent(tokens[end + 2], "with") &&
      isPunct(tokens[end + 3], "(")
    ) {
      const [language, value, ...more] = items(tokens, end + 3);
      if (more.length > 0 || language?.[0].type !== "string" || value?.[0].type !== "string") {
        readable = false;
      } else {
        pairs.push([language[0].value, value[0]]);
      }
      end = closing(tokens, end + 3);
    }
    if (readable) replace(tokens[at].start, tokens[end].end, sourceText(tokens[at], pairs));
    else problem(tokens[at], "a label whose text is not a string literal");
    return end;
  };

  /** The `.label("en", "…")` and `.description("en", "…")` calls of one method chain. */
  const seen = new Set();
  const chain = (first) => {
    const calls = { label: [], description: [] };
    let at = first;
    while (
      isPunct(tokens[at], ".") &&
      tokens[at + 1]?.type === "ident" &&
      isPunct(tokens[at + 2], "(")
    ) {
      const end = closing(tokens, at + 2);
      const name = tokens[at + 1].value;
      const given = items(tokens, at + 2);
      seen.add(at);
      if (name in calls && given.length === 2 && given[0][0].type === "string") {
        if (/^[a-z]{2}$/.test(given[0][0].value)) calls[name].push({ at, end, given });
      }
      at = end + 1;
    }
    for (const found of Object.values(calls)) {
      if (found.length === 0) continue;
      if (found.some(({ given }) => given[1].length !== 1 || given[1][0].type !== "string")) {
        problem(tokens[found[0].at], "a label whose text is not a string literal");
        continue;
      }
      const pairs = found.map(({ given }) => [given[0][0].value, given[1][0]]);
      const literal = sourceText(tokens[found[0].at], pairs);
      if (!literal) continue;
      for (const [index, call] of found.entries()) {
        if (index === 0) {
          replace(tokens[call.at + 2].end, tokens[call.end].start, literal);
        } else {
          // A comment before the call stays, with the line break that ends it.
          const before = tokens[call.at - 1].end;
          const comment = source.slice(before, tokens[call.at].start).trim() !== "";
          replace(comment ? tokens[call.at].start : before, tokens[call.end].end, "");
        }
      }
    }
  };

  /** Whether the bracket at `open` holds the arguments of a call that takes a text. */
  const takesText = (open) => {
    const [name, colon] = [tokens[open - 1], tokens[open - 2]];
    if (!isPunct(tokens[open], "(") || name?.type !== "ident") return false;
    if (isPunct(colon, ".")) return TEXT_METHODS.has(name.value);
    return isPunct(colon, ":") && TEXT_TYPES.has(tokens[open - 4]?.value);
  };

  /** Whether the bracket at `open` starts a tuple, and not the arguments of a call. */
  const startsTuple = (open) => {
    const before = tokens[open - 1];
    if (isPunct(before, ">")) return isPunct(tokens[open - 2], "=");
    return (
      isIdent(before, "return") || (before?.type === "punct" && "(,[={};&|".includes(before.value))
    );
  };

  // An `("English", "Dutch")` pair is the text of an admin screen only where the file uses
  // `oxleaf::admin::resource`, and there with certainty only as an argument of a call that takes a
  // text or before `.into()`. Any other pair is printed.
  const describesScreens = /\badmin::resource\b/.test(source);
  const open = [];
  for (let at = 0; at < tokens.length; at += 1) {
    const token = tokens[at];
    if (isPunct(token, "#") && isPunct(tokens[at + 1], "[")) {
      attribute(at);
      at = closing(tokens, at + 1);
      continue;
    }
    if (
      isIdent(token, "Label") &&
      isPunct(tokens[at + 1], ":") &&
      isIdent(tokens[at + 3], "new") &&
      isPunct(tokens[at + 4], "(")
    ) {
      at = label(at);
      continue;
    }
    if (isPunct(token, ".") && !seen.has(at)) chain(at);
    if (isPunct(token, "(") && describesScreens) {
      const end = closing(tokens, at);
      const pair = items(tokens, at);
      const isPair =
        pair.length === 2 && pair.every((item) => item.length === 1 && item[0].type === "string");
      const converted =
        isPunct(tokens[end + 1], ".") &&
        isIdent(tokens[end + 2], "into") &&
        isPunct(tokens[end + 3], "(");
      if (isPair && startsTuple(at)) {
        const [[english], [dutch]] = pair;
        if (!open.at(-1) && !converted) {
          problem(token, `("${english.value}", "${dutch.value}") may be a text in two languages`);
          at = end;
          continue;
        }
        const literal = sourceText(token, [
          ["en", english],
          ["nl", dutch],
        ]);
        replace(token.start, tokens[end].end, literal);
        at = end;
        continue;
      }
    }
    if (token.type === "punct" && token.value in CLOSING) {
      open.push(takesText(at));
    } else if (token.type === "punct" && ")]}".includes(token.value)) {
      open.pop();
    }
  }

  let converted = source;
  for (const { start, end, value } of edits.sort((a, b) => b.start - a.start)) {
    converted = converted.slice(0, start) + value + converted.slice(end);
  }
  const line = (token) => source.slice(0, token.start).split("\n").length;
  return {
    source: converted,
    translations: translations.map(({ at, ...entry }) => ({ ...entry, line: line(at) })),
    problems,
  };
}

/** Every `.rs` file under a directory, sorted by path. */
function rustFiles(directory) {
  return readdirSync(directory, { recursive: true })
    .filter((name) => name.endsWith(".rs"))
    .map((name) => join(directory, name))
    .sort();
}

/** Adds `admin_languages` to the registration when it has none, with the languages that can boot. */
function offer(source, languages) {
  if (/\.admin_languages\s*\(/.test(source)) return source;
  const list = ["en", ...languages.filter((language) => SHIPPED.includes(language))]
    .map((language) => JSON.stringify(language))
    .join(", ");
  return source.replace(
    /(fn\s+configure\s*\(\s*(\w+)\s*:\s*&mut\s+(?:\w+::)*Oxleaf\s*,?\s*\)\s*\{\n)/,
    (_, head, name) => `${head}    ${name}.admin_languages([${list}]);\n\n`,
  );
}

/** Converts a site in place; the places it left alone, as `file:line: why`. */
export function convertSite(site) {
  const printed = [];
  const lang = new Map();
  const load = (language) => {
    if (!lang.has(language)) {
      const path = join(site, "lang", `${language}.json`);
      const texts = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
      lang.set(language, { path, texts, changed: false });
    }
    return lang.get(language);
  };
  for (const file of rustFiles(join(site, "src"))) {
    const before = readFileSync(file, "utf8");
    const { source, translations, problems } = convertSource(before);
    const name = relative(site, file);
    const places = problems.map(({ line, message }) => ({ line, message }));
    for (const { language, text, value, line } of translations) {
      const entry = load(language);
      if (!Object.hasOwn(entry.texts, text)) {
        entry.texts[text] = value;
        entry.changed = true;
      } else if (entry.texts[text] !== value) {
        const message = `"${text}" has two translations in ${language}: kept "${entry.texts[text]}", left out "${value}"`;
        places.push({ line, message });
      }
    }
    places.sort((a, b) => a.line - b.line);
    printed.push(...places.map(({ line, message }) => `${name}:${line}: ${message}`));
    if (source !== before) writeFileSync(file, source);
  }
  for (const { path, texts, changed } of lang.values()) {
    if (!changed) continue;
    mkdirSync(join(site, "lang"), { recursive: true });
    const sorted = Object.fromEntries(
      Object.entries(texts).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
    writeFileSync(path, `${JSON.stringify(sorted, null, 2)}\n`);
  }
  const registration = join(site, "src", "oxleaf.rs");
  if (lang.size > 0 && existsSync(registration)) {
    const before = readFileSync(registration, "utf8");
    const after = offer(before, [...lang.keys()].sort());
    if (after !== before) {
      writeFileSync(registration, after);
      for (const language of [...lang.keys()].filter((found) => !SHIPPED.includes(found)).sort()) {
        printed.push(
          `src/oxleaf.rs:1: Oxleaf has no admin texts in ${language}: register them with \`admin_texts\`, then add "${language}" to \`admin_languages\``,
        );
      }
    } else if (!/\.admin_languages\s*\(/.test(before)) {
      printed.push("src/oxleaf.rs:1: no `configure` to add `admin_languages` to");
    }
  }
  return printed;
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) {
  const site = argv[2];
  if (!site || !existsSync(join(site, "src"))) {
    stderr.write("usage: node labels-to-lang.mjs <site directory>, the one that holds src/\n");
    exit(2);
  }
  const places = convertSite(site);
  for (const place of places) stdout.write(`${place}\n`);
  exit(places.length > 0 ? 1 : 0);
}
