import { existsSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import express, { type Express, type Response } from "express";
import { config } from "./config.js";
import { logger } from "./logger.js";

/* ── Serving the web app from the API (single-service deploys) ───────────────────
 * On a host like Render the API can also serve the built web app (apps/web/dist), so the whole product
 * runs as ONE service on ONE origin: the session cookie stays first-party (no cross-site cookie rules),
 * there's no CORS on the web path, and there's one URL to remember. The native app is unaffected — it
 * ships its own copy of the bundle and calls /api with a Bearer token.
 *
 * Off by default in development (Vite serves the app with HMR). On when SERVE_WEB=1, or in production
 * whenever the build output exists. Everything under /api keeps its JSON 404s. */

/** Static files that should 404 when missing instead of falling back to index.html — a stale hashed
 *  asset after a redeploy must fail loudly (the page reloads), not parse HTML as JavaScript. */
const STATIC_EXT = /\.(?:js|mjs|css|map|json|webmanifest|txt|xml|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|wasm)$/i;

/** Headers for HTML responses, read from the `/*` block of the Netlify/Cloudflare-style `_headers` file
 *  that Vite copies into dist/ (it carries the app's CSP). Unknown formats are ignored safely. */
function pageHeaders(dir: string): Record<string, string> {
  const file = join(dir, "_headers");
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  let inBlock = false;
  for (const raw of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    if (!/^\s/.test(raw)) {
      inBlock = raw.trim() === "/*";
      continue;
    }
    if (!inBlock) continue;
    const idx = raw.indexOf(":");
    if (idx > 0) out[raw.slice(0, idx).trim()] = raw.slice(idx + 1).trim();
  }
  return out;
}

export function mountWeb(app: Express, opts: { dir: string; serve: boolean } = config.web): boolean {
  const { dir, serve } = opts;
  if (!serve) return false;
  const indexFile = join(dir, "index.html");
  if (!existsSync(indexFile)) {
    if (process.env.SERVE_WEB) logger.warn({ dir }, "SERVE_WEB is on but the web build is missing — run the web build first");
    return false;
  }
  const headers = pageHeaders(dir);
  const indexHtml = readFileSync(indexFile, "utf8");
  const sendPage = (res: Response) => {
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    res.setHeader("Cache-Control", "no-cache"); // always revalidate the shell so a redeploy shows up at once
    res.type("html").send(indexHtml);
  };

  const assetsDir = `${sep}assets${sep}`;
  app.use(
    express.static(dir, {
      index: false,
      setHeaders(res, path) {
        // Vite fingerprints everything under /assets → safe to cache forever. The rest (sw.js, manifest,
        // theme-init.js, icons) revalidates so updates land immediately.
        res.setHeader("Cache-Control", path.includes(assetsDir) ? "public, max-age=31536000, immutable" : "no-cache");
      },
    }),
  );

  // SPA fallback: any other GET outside /api renders the app shell; React Router takes it from there.
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (req.path === "/api" || req.path.startsWith("/api/")) return next();
    if (STATIC_EXT.test(req.path)) return next();
    sendPage(res);
  });

  logger.info({ dir }, "serving the web app from the API");
  return true;
}
