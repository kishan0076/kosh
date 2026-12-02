import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/* ── Route-level code splitting ─────────────────────────────────────────────────
 * Every page used to ship in one ~1.2 MB startup chunk that a phone had to download (web) and parse
 * (web + native) before the first screen was interactive. The everyday screens (Home, Library, Inbox,
 * Add, item pages) stay in the main chunk; the rest load on first visit behind the route's skeleton.
 *
 * Pages are named exports, so `load` returns the component itself. */

const RELOAD_FLAG = "kosh.chunk-reload";

export type LazyPage<P> = LazyExoticComponent<ComponentType<P>> & { preload: () => Promise<unknown> };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyPage<P = any>(load: () => Promise<ComponentType<P>>): LazyPage<P> {
  let pending: Promise<ComponentType<P>> | null = null;
  const fetchOnce = () => (pending ??= load().catch((err: unknown) => {
    pending = null; // allow a retry on the next navigation
    throw err;
  }));
  const Page = lazy(async () => {
    try {
      return { default: await fetchOnce() };
    } catch (err) {
      // A redeploy replaced the fingerprinted chunks this (stale) app shell points at. Reload ONCE so the
      // fresh shell loads; a second failure in the same session is a real outage → the error boundary.
      if (!isNativeShell() && !sessionFlag()) {
        setSessionFlag();
        window.location.reload();
        return new Promise<never>(() => {});
      }
      throw err;
    }
  }) as LazyPage<P>;
  Page.preload = fetchOnce;
  return Page;
}

/** Warm the lazy chunks once the app is idle so later navigations are instant — skipped on Data Saver /
 *  2G, where the user pays for every byte. Also clears the one-shot reload guard after a healthy start. */
export function preloadPages(pages: { preload: () => Promise<unknown> }[], delayMs = 2500): void {
  window.setTimeout(() => {
    try {
      sessionStorage.removeItem(RELOAD_FLAG);
    } catch {
      /* storage unavailable */
    }
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "")) return;
    const idle = (cb: () => void) => {
      if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(cb, { timeout: 4000 });
      else globalThis.setTimeout(cb, 200); // Safari < 18 has no requestIdleCallback
    };
    // One at a time, each in its own idle slot, so warming never competes with the user's first taps.
    const queue = [...pages];
    const next = () => {
      const page = queue.shift();
      if (!page) return;
      idle(() => void page.preload().catch(() => {}).finally(next));
    };
    next();
  }, delayMs);
}

function isNativeShell(): boolean {
  // The native app bundles every chunk locally — a failed import there is a real bug, never staleness.
  const cap = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

function sessionFlag(): boolean {
  try {
    return sessionStorage.getItem(RELOAD_FLAG) === "1";
  } catch {
    return true; // can't remember that we reloaded → don't risk a reload loop
  }
}

function setSessionFlag(): void {
  try {
    sessionStorage.setItem(RELOAD_FLAG, "1");
  } catch {
    /* unavailable — sessionFlag() then reports true, so no loop */
  }
}
