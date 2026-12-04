import { StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { MotionConfig } from "motion/react";
import "./index.css";
import { initTheme } from "@/lib/theme";
import { isNative } from "@/lib/native";
import { installNativeApiAuth } from "@/lib/apiAuth";
import { lazyPage, preloadPages } from "@/lib/lazyPage";
import { preloadMarkdown } from "@/components/markdown";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AppShell } from "@/components/layout/AppShell";
// Everyday screens ship in the main chunk (instant on launch and on the bottom tabs)…
import { Home } from "@/pages/Home";
import { Library } from "@/pages/Library";
import { ItemPage } from "@/pages/ItemPage";
import { Inbox } from "@/pages/Inbox";
import { Add } from "@/pages/Add";
import { NotFound } from "@/pages/NotFound";

// …everything else loads on first visit (behind the route-shaped skeleton) and is warmed when idle.
const Skills = lazyPage(() => import("@/pages/Skills").then((m) => m.Skills));
const SkillEditor = lazyPage(() => import("@/components/skills/SkillEditor").then((m) => m.SkillEditor));
const GithubV2 = lazyPage(() => import("@/pages/GithubV2").then((m) => m.GithubV2));
const Drive = lazyPage(() => import("@/pages/Drive").then((m) => m.Drive));
const DriveV2 = lazyPage(() => import("@/pages/DriveV2").then((m) => m.DriveV2));
const Vault = lazyPage(() => import("@/pages/Vault").then((m) => m.Vault));
const Prompts = lazyPage(() => import("@/pages/Prompts").then((m) => m.Prompts));
const Trash = lazyPage(() => import("@/pages/Trash").then((m) => m.Trash));
const Collections = lazyPage(() => import("@/pages/Collections").then((m) => m.Collections));
const CollectionDetail = lazyPage(() => import("@/pages/Collections").then((m) => m.CollectionDetail));
const Packs = lazyPage(() => import("@/pages/Packs").then((m) => m.Packs));
const PackDetail = lazyPage(() => import("@/pages/Packs").then((m) => m.PackDetail));
const PublicPack = lazyPage(() => import("@/pages/PublicPack").then((m) => m.PublicPack));
const PublicCollection = lazyPage(() => import("@/pages/PublicCollection").then((m) => m.PublicCollection));
const Settings = lazyPage(() => import("@/pages/Settings").then((m) => m.Settings));
const Share = lazyPage(() => import("@/pages/Share").then((m) => m.Share));
const SearchPage = lazyPage(() => import("@/pages/Search").then((m) => m.SearchPage));
const Digest = lazyPage(() => import("@/pages/Digest").then((m) => m.Digest));
const Automations = lazyPage(() => import("@/pages/Automations").then((m) => m.Automations));
const Security = lazyPage(() => import("@/pages/Security").then((m) => m.Security));
const Bulk = lazyPage(() => import("@/pages/Bulk").then((m) => m.Bulk));
const Registry = lazyPage(() => import("@/pages/Registry").then((m) => m.Registry));
const Admin = lazyPage(() => import("@/pages/Admin").then((m) => m.Admin));

initTheme();
// Native app: send the stored session token with every API request, as the cookie does on the web.
installNativeApiAuth();

// Most-visited first, so the pages a user is likeliest to open next are warm soonest.
// The markdown renderer goes first: the item detail panel (opened from Home, Library and Inbox) needs it.
preloadPages([{ preload: preloadMarkdown }, Skills, Prompts, SearchPage, Collections, Settings, Packs, Digest, Trash, SkillEditor, Registry, Security, Automations, Bulk, GithubV2, DriveV2, Drive, Vault, Admin, Share]);

// Register the PWA service worker (share target, installability, light offline shell). Not inside the
// native app: the bundle is served from a custom scheme where service workers aren't supported (iOS).
if ("serviceWorker" in navigator && import.meta.env.PROD && !isNative) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
    <BrowserRouter>
      {/* Last-resort boundary: a crash in the shell chrome/overlays (outside the routed page) shows a
          recovery card instead of a white screen. Page-level crashes are caught by the inner boundary
          around the Outlet, which keeps the shell intact. */}
      <ErrorBoundary>
      <Routes>
        {/* Public, unauthenticated pack view — outside AppShell so it renders without login. */}
        {/* Outside AppShell (and its page Suspense), so each lazy public page brings its own boundary. */}
        <Route path="/p/:slug" element={<Suspense fallback={null}><PublicPack /></Suspense>} />
        <Route path="/c/:slug" element={<Suspense fallback={null}><PublicCollection /></Suspense>} />
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="add" element={<Add />} />
          <Route path="search" element={<SearchPage />} />
          <Route path="digest" element={<Digest />} />
          <Route path="automations" element={<Automations />} />
          <Route path="items/:id" element={<ItemPage />} />
          {/* The old folder→new-repo page folded into /github/new (Start from a folder). */}
          <Route path="publish" element={<Navigate to="/github/new" replace />} />
          {/* Wildcard: the GitHub module owns its sub-routes (list, new, upload, :owner/:repo/*). */}
          <Route path="github/*" element={<GithubV2 />} />
          <Route path="drive" element={<Drive />} />
          {/* Wildcard: Drive V2 owns its sub-routes (my-drive / recent / starred / … / insights / activity). */}
          <Route path="drive-v2/*" element={<DriveV2 />} />
          <Route path="vault" element={<Vault />} />
          <Route path="inbox" element={<Inbox />} />
          <Route path="library" element={<Library />} />
          <Route path="skills" element={<Skills />} />
          <Route path="skills/new" element={<SkillEditor />} />
          <Route path="skills/:id/edit" element={<SkillEditor />} />
          <Route path="prompts" element={<Prompts />} />
          <Route path="packs" element={<Packs />} />
          <Route path="packs/:id" element={<PackDetail />} />
          <Route path="collections" element={<Collections />} />
          <Route path="collections/:slug" element={<CollectionDetail />} />
          <Route path="trash" element={<Trash />} />
          <Route path="security" element={<Security />} />
          <Route path="bulk" element={<Bulk />} />
          <Route path="registry" element={<Registry />} />
          <Route path="admin" element={<Admin />} />
          <Route path="settings" element={<Settings />} />
          <Route path="share" element={<Share />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
      </ErrorBoundary>
    </BrowserRouter>
    </MotionConfig>
  </StrictMode>,
);
