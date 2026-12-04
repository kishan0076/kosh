import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Loader2, WifiOff } from "lucide-react";
import { ErrorBoundary } from "../ErrorBoundary";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { BottomNav } from "./BottomNav";
import { CommandPalette } from "../palette/CommandPalette";
import { DetailPanel } from "../detail/DetailPanel";
import { VerdictDialog } from "../detail/VerdictDialog";
import { ConfirmDialog } from "../ConfirmDialog";
import { HelpSheet } from "../HelpSheet";
import { Toaster } from "../Toaster";
import { LoginScreen } from "../LoginScreen";
import { Button } from "../ui";
import { HydrationBar } from "../HydrationBar";
import { PageSkeleton, skeletonFor } from "../PageSkeleton";
import { PageTransition } from "../PageTransition";
import { useUi } from "@/data/ui";
import { useData } from "@/data/store";
import { api, backendEnabled } from "@/data/api";
import { closeExternal, isNative, minimizeApp, onBackButton, onDeepLink } from "@/lib/native";
import { useScrollMemory } from "@/lib/useScrollMemory";

const COLLAPSE_KEY = "kosh.sidebar.collapsed";

// Free hosting (e.g. Render's free plan) sleeps when idle and takes up to a minute to answer the first
// request. Until the first hydrate succeeds, a failure inside this window is retried automatically under a
// "waking up" notice instead of surfacing the offline banner; a slow first load shows the notice too.
const WAKE_BUDGET_MS = 75_000;
const WAKE_NOTICE_MS = 4_000;
const WAKE_RETRY_MS = 2_000;

export function AppShell() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const setPalette = useUi((s) => s.setPalette);
  const setHelp = useUi((s) => s.setHelp);
  const initBackend = useData((s) => s.initBackend);
  const hydrated = useData((s) => s.hydrated);
  const backendError = useData((s) => s.backendError);
  const needsLogin = useData((s) => s.needsLogin);
  const completeLogin = useData((s) => s.completeLogin);
  const toast = useUi((s) => s.toast);
  // A Retry from the offline banner re-runs the hydrate with the app still mounted; the only
  // indication is the top progress bar (the banner clears while it's in flight and returns on failure).
  const [retrying, setRetrying] = useState(false);
  // <main> is the page scroller: new pages open at the top, Back restores where you were.
  const mainRef = useRef<HTMLElement>(null);
  const rememberScroll = useScrollMemory(mainRef);

  // Cold-start handling for a sleeping server (see WAKE_BUDGET_MS).
  const mountedAt = useRef(Date.now());
  const everHydrated = useRef(false);
  if (hydrated && !backendError) everHydrated.current = true;
  const [slowStart, setSlowStart] = useState(false);
  useEffect(() => {
    if (!backendEnabled) return;
    const t = window.setTimeout(() => setSlowStart(true), WAKE_NOTICE_MS);
    return () => window.clearTimeout(t);
  }, []);
  const withinWake =
    backendEnabled && !everHydrated.current && Date.now() - mountedAt.current < WAKE_BUDGET_MS && navigator.onLine !== false;
  useEffect(() => {
    if (!backendError || !withinWake) return;
    const t = window.setTimeout(() => {
      useData.setState({ backendError: null, hydrated: false }); // back to the skeleton while it retries
      void initBackend();
    }, WAKE_RETRY_MS);
    return () => window.clearTimeout(t);
  }, [backendError, withinWake, initBackend]);
  const waking = withinWake && (slowStart || Boolean(backendError));

  useEffect(() => {
    void initBackend();
  }, [initBackend]);

  // Native app: OAuth flows run in the system browser and come back as kosh:// deep links.
  //   kosh://auth?code=…            → exchange the one-time code for a session token, then hydrate
  //   kosh://connected?provider=…   → a Connect (GitHub / Google) flow finished; refresh the user
  useEffect(
    () =>
      onDeepLink((url) => {
        void closeExternal();
        const host = url.host || url.pathname.replace(/^\/+/, "");
        if (host === "auth") {
          const code = url.searchParams.get("code");
          if (!code) return;
          api
            .mobileExchange(code)
            .then(({ token }) => completeLogin(token))
            .catch((err: unknown) => toast({ message: "Sign-in didn't complete", description: err instanceof Error ? err.message : undefined, tone: "danger" }));
        } else if (host === "connected") {
          const err = url.searchParams.get("github_error") ?? url.searchParams.get("error");
          if (err) {
            toast({ message: "Connection failed", description: err, tone: "danger" });
            return;
          }
          const who = url.searchParams.get("github_connected") ?? url.searchParams.get("connected");
          void api.me().then((me) => useData.setState({ user: me.user })).catch(() => {});
          toast({ message: `Connected${who ? ` as ${who}` : ""}`, tone: "ok" });
        }
      }),
    [completeLogin, toast],
  );

  // Android Back, the way native apps behave: close whatever is on top (dialog, menu, sheet, palette,
  // drawer) → step back through the app's history → on Home, send the app to the background. Without a
  // listener Capacitor just walked WebView history, so Back "navigated under" an open dialog.
  const drawerOpen = useRef(mobileOpen);
  drawerOpen.current = mobileOpen;
  const path = useRef(location.pathname);
  path.current = location.pathname;
  useEffect(
    () =>
      onBackButton((canGoBack) => {
        const ui = useUi.getState();
        if (ui.confirm) return ui.closeConfirm();
        if (ui.verdictItemId) return ui.closeVerdict();
        if (ui.paletteOpen) return ui.setPalette(false);
        if (ui.helpOpen) return ui.setHelp(false);
        if (ui.trayOpen) return ui.setTray(false);
        if (ui.panel) return ui.closePanel();
        if (drawerOpen.current) return setMobileOpen(false);
        // Page-level overlays (Modal/sheets, dropdown and context menus) all close on Escape.
        if (document.querySelector('[role="menu"], [role="dialog"][aria-modal="true"]')) {
          const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
          target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
          return;
        }
        if (path.current === "/") return minimizeApp();
        if (canGoBack) return navigate(-1);
        navigate("/", { replace: true });
      }),
    [navigate],
  );

  const toggleCollapse = () => {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || (e.target as HTMLElement)?.isContentEditable;
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        // Read the store here rather than subscribing: a subscription re-rendered the whole shell (tab bar
        // included, whose shared pill then re-measured the page) every time the palette opened or closed.
        setPalette(!useUi.getState().paletteOpen);
      }
      if (e.key === "?" && !typing) {
        e.preventDefault();
        setHelp(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPalette, setHelp]);

  if (needsLogin) return <LoginScreen />;

  // First load in backend mode: the shell (topbar, drawer — both data-light) paints at once and the
  // page slot shows a route-shaped skeleton until the hydrate lands, so a deep link already looks like
  // where it's going and nothing jumps when the content arrives.
  const hydrating = backendEnabled && ((!hydrated && !backendError) || waking); // auto-retries keep the skeleton
  const retry = () => {
    setRetrying(true);
    useData.setState({ backendError: null });
    void initBackend().finally(() => setRetrying(false));
  };

  return (
    <div className="flex h-dvh overflow-hidden bg-background">
      <HydrationBar active={hydrating || retrying} />
      <Sidebar collapsed={collapsed} onToggleCollapse={toggleCollapse} mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onOpenMobileNav={() => setMobileOpen(true)} />
        {backendError && !waking && (
          <div role="alert" className="reveal-in flex flex-wrap items-center gap-2 border-b border-danger/30 bg-danger-soft px-4 py-2 text-[13px] text-danger sm:px-5">
            <WifiOff size={15} className="shrink-0" />
            {import.meta.env.DEV && !isNative ? (
              <span className="min-w-0 flex-1">Can't reach the Kosh API — changes won't be saved. Start it with <code className="whitespace-nowrap rounded bg-surface px-1 py-0.5 font-mono text-[11px]">npm run api</code>.</span>
            ) : (
              <span className="min-w-0 flex-1">Can't reach the Kosh server — check your connection. Changes won't be saved until it's back.</span>
            )}
            <Button variant="outline" size="sm" onClick={retry}>Retry</Button>
          </div>
        )}
        {waking && (
          // Free hosting sleeps when idle; the first request can take up to a minute. Say so instead of a
          // silent skeleton that looks frozen (or an offline error after the first 10 s timeout).
          <div role="status" className="reveal-in flex items-center gap-2 border-b border-border bg-primary-soft/60 px-4 py-2 text-[13px] text-foreground sm:px-5">
            <Loader2 size={15} className="shrink-0 animate-spin text-primary motion-reduce:animate-none" />
            <span className="min-w-0 flex-1">Waking up the server — the first load after a quiet spell can take up to a minute.</span>
          </div>
        )}
        <main ref={mainRef} onScroll={rememberScroll} className="app-main min-h-0 flex-1 overflow-y-auto overscroll-y-contain pb-safe">
          {/* Fluid content — fills the width with a small responsive side gutter (16–20px), no fixed max width. */}
          <div className="w-full px-4 py-6 sm:px-5">
            {hydrating ? (
              <PageSkeleton variant={skeletonFor(location.pathname)} />
            ) : (
              /* A page crash shows an in-place recovery card (keeping the shell) instead of white-screening;
                 the resetKey clears it automatically once the user navigates elsewhere. */
              <ErrorBoundary resetKey={location.pathname + location.search}>
                <PageTransition />
              </ErrorBoundary>
            )}
          </div>
        </main>
        <BottomNav onOpenMenu={() => setMobileOpen(true)} menuOpen={mobileOpen} />
      </div>

      <CommandPalette />
      <DetailPanel />
      <VerdictDialog />
      <ConfirmDialog />
      <HelpSheet />
      <Toaster />
    </div>
  );
}
