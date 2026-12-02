import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { mountWeb } from "./web.js";

/** A throwaway "dist" folder shaped like the Vite build. */
function fakeBuild(): string {
  const dir = mkdtempSync(join(tmpdir(), "kosh-web-"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>Kosh</title><div id=root></div>");
  writeFileSync(
    join(dir, "_headers"),
    "# comment\n/*\n  Content-Security-Policy: default-src 'self'; font-src 'self'\n  X-Frame-Options: DENY\n/other\n  X-Ignored: yes\n",
  );
  writeFileSync(join(dir, "sw.js"), "self.addEventListener('fetch', () => {});");
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "assets", "index-abc123.js"), "console.log('kosh')");
  return dir;
}

/** Mirrors app.ts: the /api router first, then the web app, then the JSON 404. */
function appWith(opts: { dir: string; serve: boolean }) {
  const app = express();
  const api = express.Router();
  api.get("/health", (_req, res) => res.json({ ok: true }));
  app.use("/api", api);
  const mounted = mountWeb(app, opts);
  app.use((_req, res) => res.status(404).json({ error: { code: "NOT_FOUND" } }));
  return { app, mounted };
}

describe("serving the web app from the API", () => {
  const dir = fakeBuild();
  const { app, mounted } = appWith({ dir, serve: true });

  it("mounts when the build exists", () => {
    expect(mounted).toBe(true);
  });

  it("renders the app shell for client-side routes, with the _headers CSP and no-cache", async () => {
    for (const path of ["/", "/library", "/items/abc-123", "/skills/x/edit"]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
      expect(res.type).toBe("text/html");
      expect(res.text).toContain('<div id=root>');
      expect(res.headers["content-security-policy"]).toBe("default-src 'self'; font-src 'self'");
      expect(res.headers["x-frame-options"]).toBe("DENY");
      expect(res.headers["x-ignored"]).toBeUndefined(); // only the `/*` block applies
      expect(res.headers["cache-control"]).toBe("no-cache");
    }
  });

  it("caches fingerprinted assets forever and revalidates the rest", async () => {
    const asset = await request(app).get("/assets/index-abc123.js");
    expect(asset.status).toBe(200);
    expect(asset.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    const sw = await request(app).get("/sw.js");
    expect(sw.status).toBe(200);
    expect(sw.headers["cache-control"]).toBe("no-cache");
  });

  it("404s a missing static file instead of answering with HTML", async () => {
    const res = await request(app).get("/assets/index-OLDHASH.js");
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("leaves /api alone — real routes answer, unknown ones keep their JSON 404", async () => {
    expect((await request(app).get("/api/health")).body).toEqual({ ok: true });
    const res = await request(app).get("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.type).toBe("application/json");
  });

  it("only answers GET/HEAD with the shell", async () => {
    expect((await request(app).post("/library")).status).toBe(404);
    expect((await request(app).head("/library")).status).toBe(200);
  });

  it("stays off when disabled or when the build is missing", () => {
    expect(appWith({ dir, serve: false }).mounted).toBe(false);
    expect(appWith({ dir: join(dir, "nope"), serve: true }).mounted).toBe(false);
  });
});
