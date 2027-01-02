import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { RAIL, WIDE, useMediaQuery } from "./media";

interface FakeMedia {
  matches: boolean;
  add: ReturnType<typeof vi.spyOn>;
  remove: ReturnType<typeof vi.spyOn>;
  setMatches(next: boolean): void;
  list: MediaQueryList;
}

function createFakeMedia(query: string, initial: boolean): FakeMedia {
  const target = new EventTarget();
  const add = vi.spyOn(target, "addEventListener");
  const remove = vi.spyOn(target, "removeEventListener");
  const state = {
    matches: initial,
    add,
    remove,
    setMatches(next: boolean) {
      state.matches = next;
      target.dispatchEvent(new Event("change"));
    },
    list: Object.defineProperties(target, {
      matches: { get: () => state.matches },
      media: { value: query },
    }) as MediaQueryList,
  };
  return state;
}

function Probe({ query, tick }: { query: string; tick: number }) {
  const matches = useMediaQuery(query);
  return <output>{`${String(tick)}:${String(matches)}`}</output>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("useMediaQuery keeps one matchMedia listener across re-renders, tracks changes, and cleans up", () => {
  const entries = new Map<string, FakeMedia>([
    [WIDE, createFakeMedia(WIDE, true)],
    [RAIL, createFakeMedia(RAIL, false)],
  ]);
  vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    const entry = entries.get(query);
    if (entry === undefined) throw new Error(`Unexpected query: ${query}`);
    return entry.list;
  });

  const { rerender, unmount } = render(<Probe query={WIDE} tick={0} />);
  expect(screen.getByRole("status").textContent).toBe("0:true");

  for (let tick = 1; tick <= 10; tick += 1) {
    rerender(<Probe query={WIDE} tick={tick} />);
  }
  const wide = entries.get(WIDE) as FakeMedia;
  const rail = entries.get(RAIL) as FakeMedia;
  expect(wide.add).toHaveBeenCalledTimes(1);
  expect(wide.remove).toHaveBeenCalledTimes(0);

  act(() => {
    wide.setMatches(false);
  });
  expect(screen.getByRole("status").textContent).toBe("10:false");
  expect(wide.add).toHaveBeenCalledTimes(1);
  expect(wide.remove).toHaveBeenCalledTimes(0);

  rerender(<Probe query={RAIL} tick={11} />);
  expect(screen.getByRole("status").textContent).toBe("11:false");
  expect(wide.remove).toHaveBeenCalledTimes(1);
  expect(rail.add).toHaveBeenCalledTimes(1);
  expect(rail.remove).toHaveBeenCalledTimes(0);

  unmount();
  expect(rail.remove).toHaveBeenCalledTimes(1);
});
