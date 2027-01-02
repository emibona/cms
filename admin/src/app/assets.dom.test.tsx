import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, expect, test } from "vitest";
import { createSessionStore, SessionContext } from "../data/session";
import { setMessages } from "../i18n";
import english from "../i18n/locales/en.json";
import { FormProviders } from "../../tests/stubs/providers";
import { createRouterStub } from "../../tests/stubs/router";
import { id } from "../../tests/ux";
import View, { type AssetRow } from "../routes/assets";

beforeAll(() => {
  setMessages("en", english);
});

afterEach(() => {
  cleanup();
});

/** The four folders of the UX fixture as `folder_list` lists them. */
const FOLDERS = {
  items: [
    { path: "archive", name: "archive", parent: "", asset_count: 0, folder_count: 0 },
    { path: "documents", name: "documents", parent: "", asset_count: 1, folder_count: 0 },
    { path: "images", name: "images", parent: "", asset_count: 3, folder_count: 1 },
    { path: "images/team", name: "team", parent: "images", asset_count: 1, folder_count: 0 },
  ],
};

function session(capabilities: readonly string[]) {
  return {
    user: {
      id: id("user.tess"),
      name: "Tess Translator",
      email: "tess@oxleaf.test",
      admin_language: "en",
      theme: "system",
    },
    ui_state: { last_site: "demo-nl", sidebar_collapsed: false, recent_leaves: [] },
    access: { capabilities: [...capabilities], sites: [] },
  };
}

function renderLibrary(capabilities: readonly string[]) {
  const props = { rows: { items: [], total: 0, page: 1, per_page: 50 }, folders: FOLDERS };
  const stub = createRouterStub({ screen: "assets", view: "assets", props });
  render(
    <FormProviders router={stub.router}>
      <SessionContext.Provider value={createSessionStore(session(capabilities))}>
        <View props={props} />
      </SessionContext.Provider>
    </FormProviders>,
  );
}

test("a user without assets.upload gets the folder tree without an actions menu per folder", () => {
  renderLibrary(["assets.view", "assets.edit"]);

  expect(screen.getByRole("tree", { name: "Folders" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Actions for images" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Actions for archive" })).toBeNull();
});

test("a user with assets.upload has the actions menu of each folder", () => {
  renderLibrary(["assets.view", "assets.upload", "assets.edit"]);

  expect(screen.getByRole("button", { name: "Actions for images" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Actions for archive" })).toBeTruthy();
});

function assetRow(assetId: string, filename: string): AssetRow {
  return {
    id: assetId,
    version: 1,
    filename,
    folder: "images",
    kind: "image",
    file_type: "jpg",
    media_type: "image/jpeg",
    size: 1024,
    width: 800,
    height: 600,
    transformable: true,
    focal_point: { x: 50, y: 50 },
    credit: "",
    url: `http://localhost:8000/storage/${filename}`,
    thumbnail_url: null,
    meta: { "demo-nl": { alt: filename, title: "" } },
    editable_meta_sites: ["demo-nl"],
    uploaded_by: { kind: "user", user: id("user.tess"), name: "Tess Translator" },
    created_at: "2026-11-25T10:00:00Z",
    updated_by: { kind: "user", user: id("user.tess"), name: "Tess Translator" },
    updated_at: "2026-11-25T10:00:00Z",
  };
}

function makeProps(current: readonly AssetRow[]) {
  return {
    rows: { items: [...current], total: current.length, page: 1, per_page: 50 },
    folders: FOLDERS,
  };
}

function renderRows(items: readonly AssetRow[], query: Record<string, string> = {}) {
  const initialProps = makeProps(items);
  const stub = createRouterStub({ screen: "assets", view: "assets", query, props: initialProps });
  const store = createSessionStore(session(["assets.view", "assets.upload", "assets.edit"]));
  const tree = (current: readonly AssetRow[]) => (
    <FormProviders router={stub.router}>
      <SessionContext.Provider value={store}>
        <View props={makeProps(current)} />
      </SessionContext.Provider>
    </FormProviders>
  );
  const { rerender } = render(tree(items));
  return {
    stub,
    reload: (next: readonly AssetRow[]) => {
      rerender(tree(next));
    },
  };
}

test("reloading the asset library keeps selected files still present, drops removed ones, and clears on page, folder or filter change", async () => {
  const first = assetRow("a-first", "first.jpg");
  const second = assetRow("a-second", "second.jpg");
  const third = assetRow("a-third", "third.jpg");
  const { stub, reload } = renderRows([first, second]);
  const user = userEvent.setup();

  await user.click(screen.getByRole("checkbox", { name: "Select first.jpg" }));
  await user.click(screen.getByRole("checkbox", { name: "Select second.jpg" }));
  expect(
    screen.getByRole("checkbox", { name: "Select first.jpg" }).getAttribute("aria-checked"),
  ).toBe("true");
  expect(
    screen.getByRole("checkbox", { name: "Select second.jpg" }).getAttribute("aria-checked"),
  ).toBe("true");

  // Reload with fresh row objects and an added file: both selected files stay selected.
  reload([assetRow("a-first", "first.jpg"), assetRow("a-second", "second.jpg"), third]);
  expect(
    screen.getByRole("checkbox", { name: "Select first.jpg" }).getAttribute("aria-checked"),
  ).toBe("true");
  expect(
    screen.getByRole("checkbox", { name: "Select second.jpg" }).getAttribute("aria-checked"),
  ).toBe("true");

  // Reload without second.jpg: first stays selected, second leaves the selection (and stays
  // unselected if it comes back later).
  reload([assetRow("a-first", "first.jpg"), third]);
  expect(
    screen.getByRole("checkbox", { name: "Select first.jpg" }).getAttribute("aria-checked"),
  ).toBe("true");
  reload([assetRow("a-first", "first.jpg"), assetRow("a-second", "second.jpg"), third]);
  expect(
    screen.getByRole("checkbox", { name: "Select first.jpg" }).getAttribute("aria-checked"),
  ).toBe("true");
  expect(
    screen.getByRole("checkbox", { name: "Select second.jpg" }).getAttribute("aria-checked"),
  ).toBe("false");

  // Changing page clears the selection.
  act(() => {
    stub.setScreen({ query: { page: "2" } });
  });
  expect(
    screen.getByRole("checkbox", { name: "Select first.jpg" }).getAttribute("aria-checked"),
  ).toBe("false");

  // Changing folder clears the selection.
  await user.click(screen.getByRole("checkbox", { name: "Select first.jpg" }));
  expect(
    screen.getByRole("checkbox", { name: "Select first.jpg" }).getAttribute("aria-checked"),
  ).toBe("true");
  act(() => {
    stub.setScreen({ query: { folder: "images" } });
  });
  expect(
    screen.getByRole("checkbox", { name: "Select first.jpg" }).getAttribute("aria-checked"),
  ).toBe("false");

  // Changing a filter clears the selection.
  await user.click(screen.getByRole("checkbox", { name: "Select first.jpg" }));
  expect(
    screen.getByRole("checkbox", { name: "Select first.jpg" }).getAttribute("aria-checked"),
  ).toBe("true");
  act(() => {
    stub.setScreen({ query: { folder: "images", type: "image" } });
  });
  expect(
    screen.getByRole("checkbox", { name: "Select first.jpg" }).getAttribute("aria-checked"),
  ).toBe("false");
});
