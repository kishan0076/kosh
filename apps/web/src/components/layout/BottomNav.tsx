import { memo, useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { Home, Inbox, LibraryBig, Menu as MenuIcon, Plus, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { useData } from "@/data/store";
import { inbox } from "@/data/selectors";

/* ── Bottom tab bar (phones + tablets) ─────────────────────────────────────────
 * Below the `lg` sidebar breakpoint the app used to be reachable only through the top-left hamburger —
 * a long stretch for a thumb. This bar puts the everyday destinations within reach: Home · Library ·
 * Add · Inbox · More (the full drawer). It is part of the shell's flex column (not `fixed`), so the
 * scrolling page ends above it and sticky footers inside a page still land on top of it.
 *
 * It publishes itself on <html> for the CSS (index.css):
 *   data-tabbar  → the layout is active: the topbar drops its own hamburger/+ (they live here now),
 *                  --tabbar-h reserves room for fixed bottom bars and toasts, and the page's own
 *                  safe-area padding steps down (this bar owns the home-indicator area).
 *   data-typing  → a text field is focused on a touch screen: the bar steps aside for the keyboard.
 *
 * Hidden on phone landscape (too little height to spend on two bars) and on focused task screens that
 * bring their own bottom action bar. */

/** Short landscape phones keep the hamburger layout; everything below the sidebar breakpoint gets tabs. */
const TABBAR_QUERY = "(max-width: 1023.98px) and (min-height: 480px)";

/** Task screens with their own sticky save/action bar — two stacked bottom bars would crowd a phone. */
const TASK_ROUTES = [/^\/skills\/new$/, /^\/skills\/[^/]+\/edit$/, /^\/github\/(new|upload)$/, /^\/github\/[^/]+\/[^/]+\/edit$/];

/** Destinations owned by the visible tabs; anything else lights up "More" (it lives in the drawer). */
const TAB_ROUTES = [/^\/$/, /^\/library/, /^\/items\//, /^\/inbox/, /^\/add/];

const NON_TEXT_INPUTS = new Set(["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image", "hidden"]);

function isTextField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(el.type);
  if (el instanceof HTMLSelectElement) return false;
  return (el as HTMLElement).isContentEditable === true;
}

/** A field inside a dialog or sheet: the overlay already covers the bar, so it needn't step aside — hiding it
 *  would only re-lay-out the whole shell under the overlay (the costly part of opening the search palette). */
const inOverlay = (el: Element | null) => !!el?.closest('[role="dialog"]');

/** True while a text field is focused on a touch device (the on-screen keyboard is up). */
function useTyping(): boolean {
  const coarse = useMediaQuery("(pointer: coarse)");
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!coarse) {
      setTyping(false);
      return;
    }
    const onIn = (e: FocusEvent) => {
      if (isTextField(e.target as Element) && !inOverlay(e.target as Element)) setTyping(true);
    };
    // Focus may be hopping between two fields; read where it landed after the event settles.
    const onOut = () => requestAnimationFrame(() => setTyping(isTextField(document.activeElement) && !inOverlay(document.activeElement)));
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, [coarse]);
  return typing;
}

export function BottomNav({ onOpenMenu, menuOpen }: { onOpenMenu: () => void; menuOpen: boolean }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // Subscribe to the count, not the item list: every saved or enriched item would otherwise re-render the bar.
  const inboxCount = useData((s) => inbox(s.items).length);
  const fits = useMediaQuery(TABBAR_QUERY);
  const typing = useTyping();
  const active = fits && !TASK_ROUTES.some((r) => r.test(pathname));
  const elsewhere = !TAB_ROUTES.some((r) => r.test(pathname));

  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-tabbar", active);
    root.toggleAttribute("data-typing", active && typing);
    return () => {
      root.removeAttribute("data-tabbar");
      root.removeAttribute("data-typing");
    };
  }, [active, typing]);

  if (!active) return null;

  return (
    <nav
      aria-label="Primary"
      className={cn(
        "no-callout relative z-30 shrink-0 select-none border-t border-border bg-background pb-[env(safe-area-inset-bottom,0px)]",
        typing && "hidden",
      )}
    >
      <ul className="mx-auto grid h-[var(--tabbar-content-h)] max-w-lg grid-cols-5 px-1">
        <Tab to="/" end icon={Home} label="Home" />
        <Tab to="/library" icon={LibraryBig} label="Library" alsoActive={/^\/items\//} />
        <li className="grid place-items-center">
          <button
            type="button"
            onClick={() => navigate("/add")}
            aria-label="Add to Kosh"
            aria-current={pathname === "/add" ? "page" : undefined}
            className={cn(
              "grid h-11 w-11 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-[0_6px_16px_-6px_color-mix(in_oklab,var(--primary)_70%,transparent)] pressable",
              pathname === "/add" && "ring-2 ring-primary/40 ring-offset-2 ring-offset-background",
            )}
          >
            <Plus size={22} strokeWidth={2.4} />
          </button>
        </li>
        <Tab to="/inbox" icon={Inbox} label="Inbox" badge={inboxCount} />
        <li className="flex">
          <button
            type="button"
            onClick={onOpenMenu}
            aria-label="More — all sections"
            aria-expanded={menuOpen}
            className={cn("flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium pressable", elsewhere || menuOpen ? "text-primary" : "text-muted")}
          >
            <TabIcon icon={MenuIcon} active={elsewhere || menuOpen} />
            <span>More</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

function Tab({ to, end, icon, label, badge, alsoActive }: { to: string; end?: boolean; icon: LucideIcon; label: string; badge?: number; alsoActive?: RegExp }) {
  const { pathname } = useLocation();
  const extra = alsoActive?.test(pathname) ?? false;
  return (
    <li className="flex">
      <NavLink
        to={to}
        end={end}
        className={({ isActive }) =>
          cn("flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium pressable", isActive || extra ? "text-primary" : "text-muted")
        }
      >
        {({ isActive }) => (
          <>
            <TabIcon icon={icon} active={isActive || extra} badge={badge} />
            <span>{label}</span>
          </>
        )}
      </NavLink>
    </li>
  );
}

/** Memoised: the active icon holds the shared-layout pill, and every re-render of it makes motion re-measure
 *  the page's layout. Without memo, focusing a text field (the bar hides for the keyboard) or any bar
 *  re-render forced a full-page reflow — ~60 ms on a mid-range phone, e.g. when the search palette opened. */
const TabIcon = memo(function TabIcon({ icon: Icon, active, badge }: { icon: LucideIcon; active: boolean; badge?: number }) {
  return (
    <span className="relative grid h-7 w-14 place-items-center">
      {active && (
        // One shared pill that glides between tabs (Material-style active indicator). Under reduced motion
        // the app-wide MotionConfig turns the glide into an instant move.
        <motion.span layoutId="tabbar-active" className="absolute inset-0 rounded-full bg-primary-soft" transition={{ type: "spring", stiffness: 520, damping: 40 }} />
      )}
      <Icon size={20} strokeWidth={active ? 2.3 : 1.9} className="relative" />
      {badge ? (
        <span className="absolute right-1.5 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold leading-none text-primary-foreground ring-2 ring-background">
          {badge > 99 ? "99+" : badge}
        </span>
      ) : null}
    </span>
  );
});
