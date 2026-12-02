import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import {
  Blocks,
  ChevronLeft,
  FolderOpen,
  Github,
  HardDrive,
  HelpCircle,
  Home,
  Inbox,
  LibraryBig,
  Newspaper,
  Package,
  PanelLeftClose,
  Plus,
  Quote,
  Search,
  Settings,
  ShieldCheck,
  Users,
  Store,
  Trash2,
  UploadCloud,
  Wand2,
  Workflow,
  X,
} from "lucide-react";
import { formatBytes } from "@kosh/shared";
import { cn } from "@/lib/cn";
import { useData } from "@/data/store";
import { inbox, live } from "@/data/selectors";
import { useUi } from "@/data/ui";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { Logo } from "./Logo";
import { Tooltip } from "../overlays";
import { Button, Progress } from "../ui";

// Drawer rows: 40px on phones (py-2.5), the designed 36px with a mouse; `.pressable` gives the press.
const ROW = "flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2.5 font-medium pressable lg:py-2";

/** A static column from `lg` up; below that the sidebar is a slide-over drawer. */
const DESKTOP_QUERY = "(min-width: 1024px)";

interface NavItem {
  to: string;
  label: string;
  icon: typeof Home;
  badge?: number;
  end?: boolean;
}

export function Sidebar({
  collapsed: collapsedPref,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  // The desktop "collapsed" preference must never leak into the phone drawer: an icon-only 76px drawer
  // with hover-tooltips and no expand control is unusable on touch. The drawer is always full width.
  const collapsed = collapsedPref && isDesktop;
  const drawerOpen = mobileOpen && !isDesktop;
  const items = useData((s) => s.items);
  const collections = useData((s) => s.collections);
  const user = useData((s) => s.user);
  const setHelp = useUi((s) => s.setHelp);
  const asideRef = useRef<HTMLElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);

  // Swipe the open drawer left to close it, like a native drawer: it follows the finger and the scrim
  // fades with it; letting go past a third of its width (or with a quick flick) closes it, otherwise it
  // eases back open. Positions are written straight to the DOM while dragging (no React renders), and
  // the CSS transitions take over again on release.
  const drag = useRef<{ id: number; x0: number; y0: number; dx: number; on: boolean; w: number; lastX: number; lastT: number; v: number } | null>(null);
  const onPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!drawerOpen || e.pointerType === "mouse") return;
    const w = asideRef.current?.offsetWidth || 1;
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, on: false, w, lastX: e.clientX, lastT: e.timeStamp, v: 0 };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (!d.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        drag.current = null; // a vertical scroll of the menu, not a swipe
        return;
      }
      if (dx > -10) return;
      d.on = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.v = (e.clientX - d.lastX) / dt;
    d.lastX = e.clientX;
    d.lastT = e.timeStamp;
    d.dx = Math.min(0, dx);
    const aside = asideRef.current;
    const scrim = scrimRef.current;
    if (aside) {
      aside.style.transition = "none";
      aside.style.translate = `${d.dx}px 0`;
    }
    if (scrim) {
      scrim.style.transition = "none";
      scrim.style.opacity = String(Math.max(0, 1 + d.dx / d.w));
    }
  };
  const endDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    if (!d.on) return;
    if (d.dx < -d.w / 3 || d.v < -0.45) onCloseMobile();
    for (const el of [asideRef.current, scrimRef.current]) {
      if (!el) continue;
      el.style.transition = "";
      el.style.translate = "";
      el.style.opacity = "";
    }
  };

  // Escape closes the drawer (tablets with a keyboard); Android's Back is handled by the shell.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCloseMobile();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, onCloseMobile]);

  const inboxCount = inbox(items).length;
  const trashCount = items.filter((i) => i.deletedAt).length;
  const digestNew = live(items).reduce((n, i) => n + (i.github?.watch?.newSince ?? 0), 0);
  const skillCount = live(items).filter((i) => i.kind === "skill").length;
  const promptCount = live(items).filter((i) => i.kind === "prompt").length;

  // Bottom scroll-fade so an overflowing drawer nav reads as scrollable (otherwise "All collections" /
  // "Trash" sit at a clean cut with nothing peeking). Shown only while there's more to scroll to below.
  const navRef = useRef<HTMLElement>(null);
  const [navFade, setNavFade] = useState(false);
  useEffect(() => {
    const el = navRef.current;
    if (!el) return;
    const check = () => setNavFade(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    el.addEventListener("scroll", check, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", check);
    };
  }, [collections.length, collapsed, mobileOpen]);

  const main: NavItem[] = [
    { to: "/", label: "Home", icon: Home, end: true },
    { to: "/add", label: "Add", icon: Plus },
    { to: "/search", label: "Search & Ask", icon: Search },
    { to: "/digest", label: "What's new", icon: Newspaper, badge: digestNew || undefined },
    { to: "/inbox", label: "Inbox", icon: Inbox, badge: inboxCount },
    { to: "/library", label: "Library", icon: LibraryBig },
    { to: "/skills", label: "Skills", icon: Blocks, badge: skillCount },
    { to: "/registry", label: "Skill registry", icon: Store },
    { to: "/prompts", label: "Prompts", icon: Quote, badge: promptCount },
    { to: "/packs", label: "Context Packs", icon: Package },
    { to: "/automations", label: "Automations", icon: Workflow },
    { to: "/bulk", label: "Bulk actions", icon: Wand2 },
    { to: "/security", label: "Security", icon: ShieldCheck },
    ...(user.isAdmin ? [{ to: "/admin", label: "Users", icon: Users } as NavItem] : []),
    { to: "/github", label: "GitHub", icon: Github },
    { to: "/drive-v2", label: "Drive", icon: HardDrive },
    { to: "/drive", label: "Drive (classic)", icon: UploadCloud },
  ];

  const storagePct = Math.round((user.storageUsed / user.storageQuota) * 100);
  const budgetPct = Math.round((user.githubBudget.remaining / user.githubBudget.total) * 100);

  return (
    <>
      {/* Drawer scrim: fades in step with the slide (and with the finger while the drawer is swiped). */}
      {!isDesktop && (
        <div
          ref={scrimRef}
          aria-hidden="true"
          onClick={onCloseMobile}
          className={cn(
            "fixed inset-0 z-40 bg-black/45 transition-opacity",
            drawerOpen ? "opacity-100 duration-[280ms] ease-[var(--ease-standard)]" : "pointer-events-none opacity-0 duration-[220ms] ease-[var(--ease-exit)]",
          )}
        />
      )}

      {/* The slide is a CSS transition of `translate` (what Tailwind v4's translate-x utilities set), so it
          runs on the compositor and stays smooth even while the app is busy: a decelerating 320ms slide in,
          a quicker accelerating 220ms slide out. The old `transition-[width,transform]` never covered
          `translate`, so the drawer used to jump open and shut with no animation at all. */}
      <aside
        ref={asideRef}
        aria-label="Main menu"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex flex-col border-r border-border bg-surface pt-safe pb-safe transition-[translate,width] lg:static lg:z-auto",
          collapsed ? "w-[76px]" : "w-[min(300px,86vw)] lg:w-[248px]",
          mobileOpen ? "translate-x-0 duration-[320ms] ease-[var(--ease-emphasized)]" : "-translate-x-full duration-[220ms] ease-[var(--ease-exit)] lg:translate-x-0 lg:duration-[320ms] lg:ease-[var(--ease-emphasized)]",
          !isDesktop && "[will-change:translate]",
          drawerOpen && "touch-pan-y shadow-[var(--shadow-lg)]",
        )}
      >
        {/* brand */}
        <div className={cn("flex h-16 items-center px-4", collapsed ? "justify-center" : "justify-between")}>
          <NavLink to="/" onClick={onCloseMobile} className="-mx-1 flex min-h-10 items-center rounded-md px-1 pressable">
            <Logo collapsed={collapsed} />
          </NavLink>
          <Button variant="ghost" size="icon" onClick={onCloseMobile} className="-mr-2 lg:hidden" aria-label="Close menu">
            <X size={18} />
          </Button>
        </div>

        {/* nav */}
        <nav
          ref={navRef}
          className={cn(
            "flex-1 space-y-1 overflow-y-auto px-3 py-2",
            drawerOpen && "touch-pan-y",
            navFade &&
              "[mask-image:linear-gradient(to_bottom,#000_calc(100%_-_28px),transparent)] [-webkit-mask-image:linear-gradient(to_bottom,#000_calc(100%_-_28px),transparent)]",
          )}
        >
          {main.map((item, i) => (
            <Reveal key={item.to} i={i} drawer={!isDesktop} open={drawerOpen}>
              <NavRow item={item} collapsed={collapsed} onClick={onCloseMobile} />
            </Reveal>
          ))}

          <Reveal i={main.length} drawer={!isDesktop} open={drawerOpen} className="pt-4">
            {!collapsed && <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-faint">Collections</div>}
            {collapsed ? (
              <NavRow item={{ to: "/collections", label: "Collections", icon: FolderOpen }} collapsed onClick={onCloseMobile} />
            ) : (
              <>
                {collections.map((c) => (
                  <NavLink
                    key={c.id}
                    to={`/collections/${c.slug}`}
                    onClick={onCloseMobile}
                    className={({ isActive }) =>
                      cn(ROW, "text-[13.5px]", isActive ? "bg-primary-soft text-primary active:bg-primary-soft/80" : "text-muted hover:bg-surface-2 hover:text-foreground active:bg-surface-2")
                    }
                  >
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
                    <span className="flex-1 truncate">{c.name}</span>
                    <span className="text-[11px] text-faint">{live(items).filter((i) => i.collections.includes(c.id)).length}</span>
                  </NavLink>
                ))}
                <NavLink
                  to="/collections"
                  onClick={onCloseMobile}
                  className={cn(ROW, "text-[13px] font-normal text-faint hover:bg-surface-2 hover:text-foreground active:bg-surface-2")}
                >
                  <FolderOpen size={16} />
                  All collections
                </NavLink>
              </>
            )}
          </Reveal>

          <Reveal i={main.length + 1} drawer={!isDesktop} open={drawerOpen} className="pt-2">
            <NavRow item={{ to: "/trash", label: "Trash", icon: Trash2, badge: trashCount || undefined }} collapsed={collapsed} onClick={onCloseMobile} />
          </Reveal>
        </nav>

        {/* status card — the meters cost ~200px, so on short phone viewports (iPhone SE, small
            Android) they yield to the nav (they remain in Settings); desktop always shows them. */}
        {!collapsed && (
          <div className="mx-3 mb-2 hidden rounded-[var(--radius-card)] border border-border bg-surface-2 p-3.5 raised [@media(min-height:760px)]:block lg:block">
            <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-muted">
              <span>Storage</span>
              <span className="tabular">{formatBytes(user.storageUsed)} / {formatBytes(user.storageQuota)}</span>
            </div>
            <Progress value={storagePct} />
            <div className="mt-3 mb-2 flex items-center justify-between text-[11px] font-medium text-muted">
              <span>GitHub budget</span>
              <span className="tabular">{user.githubBudget.remaining.toLocaleString()} left</span>
            </div>
            <Progress value={budgetPct} tone="ok" />
          </div>
        )}

        {/* footer */}
        <div className="space-y-1 border-t border-border px-3 py-3">
          <NavRow item={{ to: "/settings", label: "Settings", icon: Settings }} collapsed={collapsed} onClick={onCloseMobile} />
          <button
            onClick={() => {
              setHelp(true);
              onCloseMobile();
            }}
            className={cn(ROW, "w-full text-[13.5px] text-muted hover:bg-surface-2 hover:text-foreground active:bg-surface-2", collapsed && "justify-center px-0")}
          >
            <HelpCircle size={18} />
            {!collapsed && "Help & shortcuts"}
          </button>
          <button
            onClick={onToggleCollapse}
            className={cn(
              "hidden w-full items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-[13px] font-medium text-faint transition-colors hover:bg-surface-2 hover:text-foreground lg:flex",
              collapsed && "justify-center px-0",
            )}
          >
            {collapsed ? <PanelLeftClose size={18} className="rotate-180" /> : <ChevronLeft size={18} />}
            {!collapsed && "Collapse"}
          </button>
        </div>
      </aside>
    </>
  );
}

/** Drawer rows ease in from the left just behind the slide, staggered by position (capped so the last
 *  rows don't lag), and reset out of sight once the drawer has slid away. Pure CSS transitions of opacity
 *  and translate, so they run on the compositor; on desktop the rows are plain. */
function Reveal({ i, drawer, open, className, children }: { i: number; drawer: boolean; open: boolean; className?: string; children: ReactNode }) {
  if (!drawer) return <div className={className}>{children}</div>;
  return (
    <div
      className={cn(className, "transition-[opacity,translate] ease-[var(--ease-standard)]", !open && "-translate-x-3.5 opacity-0")}
      style={{ transitionDuration: open ? "260ms" : "0ms", transitionDelay: open ? `${60 + Math.min(i, 12) * 18}ms` : "240ms" }}
    >
      {children}
    </div>
  );
}

function NavRow({ item, collapsed, onClick }: { item: NavItem; collapsed: boolean; onClick: () => void }) {
  const Icon = item.icon;
  const content = (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onClick}
      className={({ isActive }) =>
        cn(
          ROW,
          "relative text-[13.5px]",
          collapsed && "justify-center px-0",
          isActive ? "bg-primary-soft text-primary active:bg-primary-soft/80" : "text-muted hover:bg-surface-2 hover:text-foreground active:bg-surface-2",
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary" />}
          <Icon size={18} className="shrink-0" />
          {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
          {!collapsed && item.badge ? (
            <span className={cn("rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular", isActive ? "bg-primary text-primary-foreground" : "bg-surface-3 text-muted")}>
              {item.badge}
            </span>
          ) : null}
          {collapsed && item.badge ? <span className="absolute right-2 top-1.5 h-1.5 w-1.5 rounded-full bg-primary" /> : null}
        </>
      )}
    </NavLink>
  );
  return collapsed ? (
    <Tooltip label={item.label} side="bottom">
      {content}
    </Tooltip>
  ) : (
    content
  );
}
