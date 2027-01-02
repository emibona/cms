import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { contentTypeOf } from "../../data/schema";
import { setMessages } from "../../i18n";
import english from "../../i18n/locales/en.json";
import { createDataStub } from "../../../tests/stubs/data";
import { FormProviders } from "../../../tests/stubs/providers";
import { id, uxSchema } from "../../../tests/ux";
import { CreateSlideOver } from "./CreateSlideOver";

beforeAll(() => {
  setMessages("en", english);
});

afterEach(() => {
  cleanup();
});

test("Create and select activated again while the new leaf's summary loads creates the leaf once", async () => {
  const created = "33333333-3333-4333-8333-333333333333";
  let answerSummary: ((value: unknown) => void) | null = null;
  const data = createDataStub({
    leaf_create: () => Promise.resolve({ leaf: created, version: 1 }),
    ref_summaries: () =>
      new Promise((resolve) => {
        answerSummary = resolve;
      }),
  });
  const type = contentTypeOf(uxSchema, "category");
  if (type === null) throw new Error("category");
  const onCreated = vi.fn();
  render(
    <FormProviders data={data}>
      <CreateSlideOver
        open
        type={type}
        site="demo-en"
        parent={id("leaf.categories")}
        onCreated={onCreated}
        onCancel={() => {}}
      />
    </FormProviders>,
  );
  const user = userEvent.setup();
  const slideOver = await screen.findByRole("dialog", { name: "Create new category" });
  await user.type(within(slideOver).getByRole("textbox", { name: "Title" }), "Seasonal");
  const button = within(slideOver).getByRole("button", { name: "Create and select" });

  await user.click(button);
  await waitFor(() => {
    // The first read is for the path of the parent, which the slug shows.
    expect(data.calls.map((call) => call.name)).toEqual([
      "ref_summaries",
      "leaf_create",
      "ref_summaries",
    ]);
  });
  // The leaf exists and its summary is still loading: the button stays busy, and neither Mod+Enter
  // nor Mod+S creates it again.
  expect(button.getAttribute("aria-busy")).toBe("true");
  await user.click(within(slideOver).getByRole("textbox", { name: "Title" }));
  await user.keyboard("{Control>}{Enter}{/Control}");
  await user.keyboard("{Meta>}{Enter}{/Meta}");
  await user.keyboard("{Control>}s{/Control}");
  await user.keyboard("{Meta>}s{/Meta}");
  (answerSummary as ((value: unknown) => void) | null)?.({
    leaves: {
      [created]: {
        title: "Seasonal",
        content_type: "category",
        path: "/categories/seasonal",
        status: "draft",
      },
    },
    assets: {},
  });
  await waitFor(() => {
    expect(onCreated).toHaveBeenCalledTimes(1);
  });
  expect(data.calls.filter((call) => call.name === "leaf_create")).toHaveLength(1);
  expect(onCreated.mock.calls[0]?.[0]).toMatchObject({ leaf: created, title: "Seasonal" });
});

test("a press outside a changed slide-over keeps track of the focus", async () => {
  const type = contentTypeOf(uxSchema, "category");
  if (type === null) throw new Error("category");
  function Host() {
    const [open, setOpen] = useState(false);
    return (
      <FormProviders data={createDataStub({})}>
        <a href="#first">First link</a>
        <button
          type="button"
          onClick={() => {
            setOpen(true);
          }}
        >
          Create new category
        </button>
        <CreateSlideOver
          open={open}
          type={type as NonNullable<typeof type>}
          site="demo-en"
          parent={null}
          onCreated={() => {}}
          onCancel={() => {
            setOpen(false);
          }}
        />
      </FormProviders>
    );
  }
  for (const choice of ["Keep editing", "Escape", "Discard"] as const) {
    render(<Host />);
    const user = userEvent.setup();
    const opener = screen.getByRole("button", { name: "Create new category" });
    await user.click(opener);
    const slideOver = await screen.findByRole("dialog", { name: "Create new category" });
    const title = within(slideOver).getByRole("textbox", { name: "Title" });
    await user.type(title, "Seasonal");
    // The press takes the focus from the field before the slide-over asks.
    const backdrop = document.querySelector(
      "[data-base-ui-portal] > [role=presentation].bg-overlay",
    );
    await user.click(backdrop as HTMLElement);
    const ask = await screen.findByRole("alertdialog", { name: "Discard changes?" });
    if (choice === "Escape") await user.keyboard("{Escape}");
    else await user.click(within(ask).getByRole("button", { name: choice }));
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(document.activeElement).toBe(choice === "Discard" ? opener : title);
    });
    cleanup();
  }
});

test("only the platform's Mod+Enter submits the slide-over, ignoring Ctrl+Option+Enter on macOS", async () => {
  const platform = vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  try {
    const type = contentTypeOf(uxSchema, "category");
    if (type === null) throw new Error("category");

    // On macOS, Ctrl+Option+Enter (VoiceOver) and Ctrl+Enter do not submit; Cmd+Enter does.
    const data = createDataStub({
      leaf_create: () =>
        Promise.resolve({ leaf: "44444444-4444-4444-8444-444444444444", version: 1 }),
      ref_summaries: () => Promise.resolve({ leaves: {}, assets: {} }),
    });
    render(
      <FormProviders data={data}>
        <CreateSlideOver
          open
          type={type}
          site="demo-en"
          parent={null}
          onCreated={() => {}}
          onCancel={() => {}}
        />
      </FormProviders>,
    );
    const user = userEvent.setup();
    const slideOver = await screen.findByRole("dialog", { name: "Create new category" });
    await user.type(within(slideOver).getByRole("textbox", { name: "Title" }), "Seasonal");

    await user.keyboard("{Control>}{Alt>}{Enter}{/Alt}{/Control}");
    await user.keyboard("{Control>}{Enter}{/Control}");
    expect(data.calls.filter((call) => call.name === "leaf_create")).toHaveLength(0);

    await user.keyboard("{Meta>}{Enter}{/Meta}");
    await waitFor(() => {
      expect(data.calls.filter((call) => call.name === "leaf_create")).toHaveLength(1);
    });
  } finally {
    platform.mockRestore();
  }
});
