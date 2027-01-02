import { afterEach, expect, test } from "vitest";
import { textOf } from "../resource/texts";
import { setExtensionMessages, setMessages, tMessage } from "./index";
import english from "./locales/en.json";

afterEach(() => {
  setExtensionMessages({});
  setMessages("en", english);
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
