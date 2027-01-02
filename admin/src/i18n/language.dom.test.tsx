import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { createDataStub } from "../../tests/stubs/data";
import { FormProviders } from "../../tests/stubs/providers";
import { dutchSchema, leafForm } from "../../tests/ux";
import { App } from "../app/App";
import { loadChrome } from "../app/chromeLoader";
import { createAppRouter, createQueryClient } from "../app/router";
import type { ViewComponent } from "../app/views";
import { createSessionStore } from "../data/session";
import { createVersionWatcher } from "../data/version";
import type { LeafForm } from "../form/model";
import { LeafFormView } from "../form/LeafFormView";
import { setLanguage, setLanguages, setMessages, t } from "./index";
import english from "./locales/en.json";
import dutch from "./locales/nl.json";

beforeAll(async () => {
  // The document's boot loads the signed-in chrome before its first render; so do these tests.
  await loadChrome();
});

afterEach(() => {
  cleanup();
});

/**
 * A screen that shows a translated text without reading the language itself: it follows a switch
 * only through the re-render from `App` (admin-architecture.md 9.5).
 */
const Assets: ViewComponent = () => <p>{t("nav.assets")}</p>;

test("AC-LANG-22 a switch loads the texts of a language once and reads the descriptions in it", async () => {
  const files: Readonly<Record<string, unknown>> = {
    "/admin/texts/en-1.json": english,
    "/admin/texts/nl-1.json": dutch,
  };
  const fetched = vi
    .spyOn(window, "fetch")
    .mockImplementation((url) => Promise.resolve(Response.json(files[url as string])));
  // A reload would start a fresh window without this marker.
  const marker = Symbol("no reload");
  (window as unknown as Record<string, unknown>)["oxleafNoReload"] = marker;

  setLanguages([
    { tag: "en", texts: "/admin/texts/en-1.json" },
    { tag: "nl", texts: "/admin/texts/nl-1.json" },
  ]);
  await setLanguage("en");
  const { router, adapter } = createAppRouter({
    queryClient: createQueryClient(),
    fetchScreen: () => new Promise(() => {}),
    watcher: createVersionWatcher("a.b"),
    location: { assign: vi.fn(), reload: vi.fn() },
    initial: { screen: "auth.login", view: "test.assets", params: {}, query: {}, props: {} },
  });
  router.history.replace("/admin/login");
  const data = createDataStub();
  render(
    <App
      router={router}
      adapter={adapter}
      loadView={() => Promise.resolve(Assets)}
      data={data}
      session={createSessionStore(null)}
    />,
  );
  expect(await screen.findByText("Assets")).toBeDefined();

  await act(async () => {
    await setLanguage("nl");
  });
  expect(document.documentElement.lang).toBe("nl");
  expect(t("leaf.save")).toBe("Opslaan");
  expect(await screen.findByText("Bestanden")).toBeDefined();
  expect(screen.queryByText("Assets")).toBeNull();

  await act(async () => {
    await setLanguage("en");
  });
  expect(document.documentElement.lang).toBe("en");
  expect(await screen.findByText("Assets")).toBeDefined();

  expect(fetched.mock.calls.map(([url]) => url)).toEqual(Object.keys(files));
  expect(
    data.calls.filter((call) => call.name === "schema_describe").map((call) => call.input),
  ).toEqual([{ language: "nl" }, { language: "en" }]);
  expect((window as unknown as Record<string, unknown>)["oxleafNoReload"]).toBe(marker);
});

/** The form of an article over the schema in a language. */
const view = (form: LeafForm) => (
  <FormProviders>
    <LeafFormView
      form={form}
      title="Form"
      readOnly={false}
      editShared
      groupName="Oxleaf Demo"
      leaf={form.leaf}
    />
  </FormProviders>
);

test("the fields of a leaf form follow the schema in another language", async () => {
  setMessages("en", english);
  const { rerender } = render(view(leafForm("leaf.helloOxleaf@demo-en")));
  expect(await screen.findByRole("textbox", { name: "Title" })).toBeDefined();

  act(() => {
    setMessages("nl", dutch);
  });
  rerender(view(leafForm("leaf.helloOxleaf@demo-en", { schema: dutchSchema })));

  expect(await screen.findByRole("textbox", { name: "Titel" })).toBeDefined();
  expect(screen.queryByRole("textbox", { name: "Title" })).toBeNull();
});
