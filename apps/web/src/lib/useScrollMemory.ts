import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/** Last scroll offset of each history entry (by location.key). */
const offsets = new Map<string, number>();

/**
 * App-like scrolling for the shell's <main>, which is the page scroller (the window itself never
 * scrolls): a newly opened page starts at the top, and Back/Forward returns to where that page was left.
 * Without it the scroller kept its offset across navigations, so tapping Home from deep in the Library
 * landed halfway down Home. Query-only changes (filters, search typing) keep the current position.
 *
 * Runs in a layout effect, after the new page's DOM is in place and before it paints, so there is no
 * visible jump. Returns the onScroll handler to attach to the scroller.
 */
export function useScrollMemory(ref: RefObject<HTMLElement | null>): () => void {
  const { key, pathname } = useLocation();
  const navType = useNavigationType();
  const shown = useRef({ key, pathname });

  useLayoutEffect(() => {
    const prev = shown.current;
    if (prev.key === key) return;
    shown.current = { key, pathname };
    const el = ref.current;
    if (!el || prev.pathname === pathname) return;
    el.scrollTop = navType === "POP" ? (offsets.get(key) ?? 0) : 0;
  }, [key, pathname, navType, ref]);

  return useCallback(() => {
    const el = ref.current;
    if (el) offsets.set(shown.current.key, el.scrollTop);
  }, [ref]);
}
