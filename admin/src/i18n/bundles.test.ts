import { beforeEach, expect, test } from "vitest";
import contract from "../../tests/fixtures/contract.gen.json";
import { ENUMS } from "../data/contract.gen";
import { checkBundle, genderProblems } from "./check";
import { enumKey, setMessages, t, type EnumFamily } from "./index";
import english from "./locales/en.json";
import dutch from "./locales/nl.json";

const en: Record<string, string> = english;
const nl: Record<string, string> = dutch;

beforeEach(() => {
  setMessages("en", english);
});

test("AC-AI18N-02 no core language has an inflected word before a label", () => {
  expect(genderProblems("en", en)).toEqual([]);
  expect(genderProblems("nl", nl)).toEqual([]);
});

test("AC-AI18N-01 every core language has the texts of English", () => {
  expect(checkBundle(en, "en", en)).toEqual([]);
  expect(checkBundle(en, "nl", nl)).toEqual([]);

  // The check itself finds each kind of problem.
  const broken: Record<string, string> = {
    ...nl,
    "leaf.save": " ",
    "move.done": "{title",
    "relation.choose": "{kind} kiezen",
  };
  delete broken["nav.main"];
  const problems = checkBundle(en, "nl", broken);
  expect(problems).toContain("nav.main: missing in nl.json");
  expect(problems).toContain("leaf.save: empty in nl.json");
  expect(problems.some((line) => line.startsWith("move.done: nl.json does not parse"))).toBe(true);
  expect(problems.some((line) => line.startsWith("relation.choose: arguments differ"))).toBe(true);
});

test("AC-LANG-27 the check knows the plurals and the inflected words of each language", () => {
  expect(checkBundle(en, "nl", { ...nl, "list.add": "Een {type} toevoegen" })).toEqual([
    "list.add: an inflected word before a label in nl.json",
  ]);
  expect(genderProblems("de", { "list.add": "Neuen {type} hinzufügen" })).toEqual([
    "list.add: an inflected word before a label in de.json",
  ]);
  const source = { n: "{n, plural, one {# problem} other {# problems}}" };
  const french = { n: "{n, plural, one {# problème} other {# problèmes}}" };
  expect(checkBundle(source, "fr", french)).toEqual(["n: no plural many in fr.json"]);
});

test("AC-LANG-25 German keeps the capital of a label in mid-sentence", () => {
  setMessages("de", { ...english, "list.empty": "Noch keine {plural}" });
  expect(t("list.empty", { plural: "Artikel" })).toBe("Noch keine Artikel");
  setMessages("nl", { ...dutch, "list.empty": "Nog geen {plural}" });
  expect(t("list.empty", { plural: "Artikel" })).toBe("Nog geen artikel");
  setMessages("en", english);
});

const FAMILIES: Readonly<Record<EnumFamily, keyof typeof ENUMS>> = {
  status: "status",
  "audit.action": "audit_code",
  "revision.event": "revision_event",
  source: "source",
  leafAction: "leaf_action",
  capability: "capability",
  userStatus: "user_status",
  "redirect.origin": "redirect_origin",
  "redirect.type": "redirect_type",
  "asset.type": "asset_type",
  "trash.kind": "trash_kind",
  theme: "theme",
  "panel.kind": "panel_kind",
  "error.kind": "error_kind",
};

test("AC-AI18N-04 every enum value and every server message key has a text in both bundles", () => {
  const keys: string[] = [];
  for (const [family, name] of Object.entries(FAMILIES) as [EnumFamily, keyof typeof ENUMS][]) {
    const values: readonly string[] = ENUMS[name];
    expect(values.length, name).toBeGreaterThan(0);
    for (const value of values) keys.push(enumKey(family, value));
  }
  const messageKeys: string[] = contract.message_keys;
  keys.push(...messageKeys);
  for (const key of keys) {
    expect(en[key], `en.json lacks ${key}`).toBeDefined();
    expect(nl[key], `nl.json lacks ${key}`).toBeDefined();
  }
  for (const key of [
    "validation.slug.taken",
    "schedule.future",
    "redirect.duplicate",
    "asset.upload.tooLarge",
  ]) {
    expect(messageKeys).toContain(key);
  }
  expect(enumKey("audit.action", "restored_from_trash")).toBe("audit.action.restoredFromTrash");
  expect(enumKey("capability", "assets.view")).toBe("capability.assetsView");
  expect(en["audit.action.restoredFromTrash"]).toBe("Restored from trash");
  expect(en["audit.action.scheduledPublish"]).toBe("Scheduled publish");
  expect(en["status.changed"]).toBe("Changed");
});

test("AC-AI18N-08 labels embedded mid-sentence are lower-cased unless they start the message", () => {
  expect(t("list.add", { type: "Article" })).toBe("Add article");
  setMessages("nl", dutch);
  expect(t("list.add", { type: "Artikel" })).toBe("Artikel toevoegen");
  setMessages("en", english);
  expect(t("relation.choose", { label: "OG image" })).toBe("Choose OG image");
  expect(t("relation.choose", { label: "Category" })).toBe("Choose category");
  expect(t("list.empty", { plural: "Articles" })).toBe("No articles yet");
  expect(t("toast.created", { type: "Article" })).toBe("Article created");
});

test("AC-AI18N-11 plural messages pick their form by the count", () => {
  expect(t("validation.summary", { n: 1 })).toBe("1 problem to fix");
  expect(t("validation.summary", { n: 3 })).toBe("3 problems to fix");
  setMessages("nl", dutch);
  expect(t("validation.summary", { n: 1 })).toBe("1 probleem op te lossen");
  expect(t("validation.summary", { n: 3 })).toBe("3 problemen op te lossen");
  setMessages("en", english);
  expect(t("move.done", { title: "Team", n: 0 }).trim()).toBe("Team moved.");
  expect(t("move.done", { title: "Team", n: 2 })).toBe("Team moved. 2 redirects created.");
});
