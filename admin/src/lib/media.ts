import { useCallback, useSyncExternalStore } from "react";

/**
 * The viewport widths of the admin's layouts, in the unit and at the values of Tailwind's `xl` and
 * `md`, so a script and a class switch at the same width: from `WIDE` the sidebar stands open,
 * from `RAIL` it is a rail, and below it is a menu. From `DOCK` (the theme's `xs`) a phone has room
 * for the preview and the details beside Save and Publish.
 */
export const WIDE = "(min-width: 80rem)";
export const RAIL = "(min-width: 48rem)";
export const DOCK = "(min-width: 22.5625rem)";

const NOOP = () => {};
const getServerSnapshot = () => true;

/** Whether a media query matches, kept current as the viewport changes. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window.matchMedia !== "function") return NOOP;
      const media = window.matchMedia(query);
      media.addEventListener("change", onChange);
      return () => {
        media.removeEventListener("change", onChange);
      };
    },
    [query],
  );
  const getSnapshot = useCallback(
    () => typeof window.matchMedia !== "function" || window.matchMedia(query).matches,
    [query],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
