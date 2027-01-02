// The bundle check: both bundles hold the same keys, no message is empty, every message parses in
// its locale with the same argument names in both languages, and no Dutch message puts an
// inflected "nieuw" before a label argument (grammatical gender is unknown for schema labels).

import { IntlMessageFormat } from "intl-messageformat";

export type Bundle = Readonly<Record<string, string>>;

type MessageFormatElement = ReturnType<IntlMessageFormat["getAst"]>[number];

/** The element types of the ICU message parser that carry an argument name. */
const TYPE = { argument: 1, number: 2, date: 3, time: 4, select: 5, plural: 6, tag: 8 } as const;

/** The argument names a parsed message uses, nested plural and select branches included. */
function argumentsOf(elements: readonly MessageFormatElement[], into: Set<string>): Set<string> {
  for (const element of elements) {
    const type: number = element.type;
    if (
      type === TYPE.argument ||
      type === TYPE.number ||
      type === TYPE.date ||
      type === TYPE.time
    ) {
      if ("value" in element && typeof element.value === "string") into.add(element.value);
    } else if (type === TYPE.plural || type === TYPE.select) {
      if ("value" in element && typeof element.value === "string") into.add(element.value);
      if ("options" in element) {
        for (const option of Object.values(element.options)) argumentsOf(option.value, into);
      }
    } else if (type === TYPE.tag && "children" in element) {
      argumentsOf(element.children, into);
    }
  }
  return into;
}

/** The argument names of a message, or the parse error. */
export function messageArguments(message: string, locale: string): string[] | Error {
  try {
    const format = new IntlMessageFormat(message, locale);
    return [...argumentsOf(format.getAst(), new Set())].sort();
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

/** Every problem of a language's texts beside the English ones, one line each; empty when they pass. */
export function checkBundle(english: Bundle, tag: string, texts: Bundle): string[] {
  const problems: string[] = [];
  const keys = new Set([...Object.keys(english), ...Object.keys(texts)]);
  for (const key of [...keys].sort()) {
    const source = english[key];
    const text = texts[key];
    if (source === undefined) {
      problems.push(`${key}: only in ${tag}.json`);
      continue;
    }
    if (text === undefined) {
      problems.push(`${key}: missing in ${tag}.json`);
      continue;
    }
    if (text.trim() === "") problems.push(`${key}: empty in ${tag}.json`);
    const expected = messageArguments(source, "en-GB");
    const given = messageArguments(text, tag);
    if (given instanceof Error) {
      problems.push(`${key}: ${tag}.json does not parse: ${given.message}`);
    } else if (Array.isArray(expected) && expected.join(",") !== given.join(",")) {
      problems.push(
        `${key}: arguments differ: en {${expected.join(", ")}}, ${tag} {${given.join(", ")}}`,
      );
    }
    for (const category of missingPlurals(text, tag)) {
      problems.push(`${key}: no plural ${category} in ${tag}.json`);
    }
  }
  return problems.concat(genderProblems(tag, texts));
}

/** The cardinal categories of a language that a plural of the message leaves out. */
function missingPlurals(message: string, tag: string): string[] {
  const wanted = new Intl.PluralRules(tag).resolvedOptions().pluralCategories;
  const missing = new Set<string>();
  const visit = (elements: readonly MessageFormatElement[]) => {
    for (const element of elements) {
      if (!("options" in element)) continue;
      const type: number = element.type;
      if (type === TYPE.plural) {
        for (const category of wanted) if (!(category in element.options)) missing.add(category);
      }
      for (const option of Object.values(element.options)) visit(option.value);
    }
  };
  try {
    visit(new IntlMessageFormat(message, tag).getAst());
  } catch {
    // A message that does not parse is a problem of its own.
  }
  return [...missing];
}

/**
 * The words per language that agree with the gender of the noun after them. A label has none that
 * the admin knows, so no message has such a word directly before a label argument.
 */
const GENDERED: Readonly<Record<string, string>> = {
  nl: "nieuw|nieuwe|een|de|het|deze|dit",
  de: "neu|neue|neuer|neues|neuen|neuem|ein|eine|einen|einem|einer|der|die|das|den|dem|dieser|diese|dieses|diesen|diesem",
  fr: "nouveau|nouvel|nouvelle|un|une|le|la|ce|cet|cette",
  es: "nuevo|nueva|un|una|el|la|este|esta",
};

/** The keys whose message has an inflected word directly before a label argument. */
export function genderProblems(tag: string, texts: Bundle): string[] {
  const words = GENDERED[tag];
  if (words === undefined) return [];
  const pattern = new RegExp(`(?<![\\p{L}])(?:${words})\\s+\\{(?:type|label|singular)\\}`, "iu");
  return Object.keys(texts)
    .filter((key) => pattern.test(texts[key] ?? ""))
    .sort()
    .map((key) => `${key}: an inflected word before a label in ${tag}.json`);
}
