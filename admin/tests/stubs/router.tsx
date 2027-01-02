// A router stub for the shell: the test sets the screen and starts and ends navigations.

import { useSyncExternalStore } from "react";
import type { AdminRouter, ScreenState } from "../../src/app/adminRouter";
import { useDelayed } from "../../src/app/pending";

export interface RouterStub {
  router: AdminRouter;
  setScreen(screen: Partial<ScreenState>): void;
  /** A navigation starts and stays pending until `finishNavigation`. */
  startNavigation(to: string): void;
  finishNavigation(screen?: Partial<ScreenState>): void;
  reloads: (readonly string[] | undefined)[];
  /** Every `navigate` call, oldest first. */
  navigations: { to: string; opts?: { replace?: boolean } }[];
  /** What `reload` does after it is recorded. */
  onReload?: () => void;
  /** What `screenProps` answers; `null` by default. */
  screenProps?: (
    screen: string,
    params: Record<string, string>,
    only: readonly string[],
  ) => Record<string, unknown> | null;
}

const EMPTY: ScreenState = {
  screen: null,
  view: null,
  params: {},
  query: {},
  props: {},
  error: null,
};

export function createRouterStub(initial: Partial<ScreenState> = {}): RouterStub {
  let screen: ScreenState = { ...EMPTY, ...initial };
  let navigating: string | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const stub: RouterStub = {
    reloads: [],
    navigations: [],
    setScreen(next) {
      screen = { ...screen, ...next };
      notify();
    },
    startNavigation(to) {
      navigating = to;
      notify();
    },
    finishNavigation(next) {
      navigating = null;
      if (next !== undefined) screen = { ...screen, ...next };
      notify();
    },
    router: {
      navigate: (to, opts) => {
        stub.navigations.push(opts === undefined ? { to } : { to, opts });
        return Promise.resolve();
      },
      reload: (only) => {
        stub.reloads.push(only);
        stub.onReload?.();
        return Promise.resolve();
      },
      ensureReloaded: () => stub.router.reload(),
      screenProps: (target, params, only) =>
        Promise.resolve(stub.screenProps?.(target, params, only) ?? null),
      useScreen: () => useSyncExternalStore(subscribe, () => screen),
      usePending: () => useDelayed(useSyncExternalStore(subscribe, () => navigating)),
      setGuard: () => {},
      Link: ({ to, children, ...rest }) => (
        <a {...rest} href={to}>
          {children}
        </a>
      ),
    },
  };
  return stub;
}
