import { afterEach, expect, test } from "vitest";
import snapshot from "../../tests/fixtures/ux-schema.gen.json";
import { textOf } from "../resource/texts";
import { pickLabel, setExtensionMessages, setMessages, tMessage } from "./index";
import english from "./locales/en.json";

afterEach(() => {
  setExtensionMessages({});
  setMessages("en", english);
});

type Labels = { en: string } & Partial<Record<string, string>>;

/** The label of a field of a content type in the UX schema snapshot. */
function fieldLabel(contentType: string, field: string): Labels {
  const type = snapshot.schema.content_types.find((entry) => entry.handle === contentType);
  const found = type?.fields.find((entry) => entry.handle === field);
  if (found === undefined) throw new Error(`no field ${contentType}.${field} in the snapshot`);
  return found.label;
}

test("AC-AI18N-07 a schema label falls back to English when the language has none", () => {
  expect(pickLabel({ en: "Title", nl: "Titel" }, "nl")).toBe("Titel");
  expect(pickLabel({ en: "Site name" }, "nl")).toBe("Site name");
  expect(pickLabel({ en: "Title", nl: "" }, "nl")).toBe("Title");
  expect(pickLabel(fieldLabel("article", "title"), "nl")).toBe("Titel");
  expect(pickLabel(fieldLabel("settings", "site_name"), "nl")).toBe("Site name");
});

test("extension messages and texts fill in arguments and keep tags as plain text", () => {
  setMessages("en", english);
  setExtensionMessages({
    "shop.sku_taken": { text: "SKU {sku} is taken" },
    "shop.sku_tag": { text: "<b>{sku}</b>" },
  });

  expect(tMessage("shop.sku_taken", { sku: "A1" })).toBe("SKU A1 is taken");
  expect(tMessage("shop.sku_tag", { sku: "A1" })).toBe("<b>A1</b>");

  expect(textOf({ text: "<b>{sku}</b>" }, { record: { sku: "A1" } })).toBe("<b>A1</b>");
  expect(textOf({ text: "Delete {sku}?" }, { record: { sku: "A1" } })).toBe("Delete A1?");
});
