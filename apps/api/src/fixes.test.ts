import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";

/** config.ts reads the environment once at import, so each case builds a fresh module graph. */
async function boot(): Promise<{ app: Express; token: string }> {
  vi.resetModules();
  vi.stubEnv("DATA_DIR", mkdtempSync(join(tmpdir(), "kosh-fixes-")));
  vi.stubEnv("ALLOW_SIGNUP", "1");
  vi.stubEnv("ADMIN_EMAIL", "");
  vi.stubEnv("ADMIN_PASSWORD", "");
  const { initStore } = await import("./db/index.js");
  await initStore();
  const { createApp } = await import("./app.js");
  const app = createApp();
  const res = await request(app)
    .post("/api/auth/register")
    .send({ email: "owner@example.com", password: "Correct-Horse-9-battery", name: "Owner", client: "mobile" });
  expect(res.status).toBe(201);
  return { app, token: res.body.token as string };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("./integrations/github.js");
  vi.doUnmock("./integrations/safe-fetch.js");
});

describe("saving something that isn't a link", () => {
  it("answers 400 BAD_URL instead of a server error", async () => {
    const { app, token } = await boot();
    const res = await request(app).post("/api/items").set("Authorization", `Bearer ${token}`).send({ url: "just a plain note, no url" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("BAD_URL");
  });
});

describe("collection slugs", () => {
  it("stay unique per user, also for names without Latin letters and on rename", async () => {
    const { app, token } = await boot();
    const make = async (name: string) =>
      (await request(app).post("/api/collections").set("Authorization", `Bearer ${token}`).send({ name })).body.collection as { id: string; slug: string };
    const a = await make("Reading list");
    const b = await make("Reading list");
    const hindi = await make("हिंदी संग्रह");
    const emoji = await make("🔥🔥");
    expect(a.slug).toBe("reading-list");
    expect(b.slug).toBe("reading-list-2");
    expect(hindi.slug).toBe("collection");
    expect(emoji.slug).toBe("collection-2");
    const renamed = await request(app).patch(`/api/collections/${emoji.id}`).set("Authorization", `Bearer ${token}`).send({ name: "Reading list" });
    expect(renamed.body.collection.slug).toBe("reading-list-3");
    // Renaming a collection to its own name keeps its slug.
    const same = await request(app).patch(`/api/collections/${a.id}`).set("Authorization", `Bearer ${token}`).send({ name: "Reading list" });
    expect(same.body.collection.slug).toBe("reading-list");
  });
});

describe("pack list item count", () => {
  it("leaves out deleted items, as the pack page does", async () => {
    const { app, token } = await boot();
    const auth = { Authorization: `Bearer ${token}` };
    const one = (await request(app).post("/api/items").set(auth).send({ url: "https://example.com/one" })).body.item.id as string;
    const two = (await request(app).post("/api/items").set(auth).send({ url: "https://example.com/two" })).body.item.id as string;
    await request(app).post("/api/packs").set(auth).send({ name: "Pack", itemIds: [one, two] });
    await request(app).delete(`/api/items/${two}`).set(auth);
    const packs = (await request(app).get("/api/packs").set(auth)).body.packs as { itemCount: number }[];
    expect(packs[0]?.itemCount).toBe(1);
  });
});

describe("GitHub rate limits", () => {
  it("recognises a used-up rate limit, and only that", async () => {
    const { isGithubRateLimited } = await import("./integrations/github.js");
    expect(isGithubRateLimited({ status: 403, message: "API rate limit exceeded for 1.2.3.4.", response: { headers: { "x-ratelimit-remaining": "0" } } })).toBe(true);
    expect(isGithubRateLimited({ status: 429, message: "You have exceeded a secondary rate limit" })).toBe(true);
    expect(isGithubRateLimited({ status: 403, message: "Repository access blocked", response: { headers: { "x-ratelimit-remaining": "42" } } })).toBe(false);
    expect(isGithubRateLimited({ status: 404, message: "Not Found" })).toBe(false);
    expect(isGithubRateLimited(new Error("socket hang up"))).toBe(false);
  });

  it("don't turn a saved repo into a dead link", async () => {
    vi.resetModules();
    vi.doMock("./integrations/github.js", async (orig) => ({
      ...(await orig<typeof import("./integrations/github.js")>()),
      enrichGithub: async () => ({ ok: false, unavailable: true }),
    }));
    vi.doMock("./integrations/safe-fetch.js", async (orig) => ({
      ...(await orig<typeof import("./integrations/safe-fetch.js")>()),
      safeFetch: async () => {
        throw new Error("offline");
      },
    }));
    vi.stubEnv("DATA_DIR", mkdtempSync(join(tmpdir(), "kosh-fixes-")));
    const { initStore, getStore } = await import("./db/index.js");
    await initStore();
    const now = new Date().toISOString();
    const item = await getStore().items.create({
      userId: "u1",
      kind: "link",
      url: "https://github.com/octo/repo",
      urlHash: "h",
      linkType: "repo",
      status: "enriching",
      tags: [],
      collections: [],
      createdAt: now,
      updatedAt: now,
    } as never);
    const { enrichItem } = await import("./modules/enrich.js");
    await enrichItem("u1", item.id);
    const after = await getStore().items.findById(item.id);
    expect(after?.status).toBe("ready");
    expect(after?.title).toBe("octo/repo");
  });
});

describe("signing out", () => {
  it("revokes that session token, but leaves the user's other sessions signed in", async () => {
    const { app, token } = await boot();
    const me = (t: string) => request(app).get("/api/me").set("Authorization", `Bearer ${t}`);
    // A second device: sign in again with the same account.
    const other = await request(app).post("/api/auth/password").send({ email: "owner@example.com", password: "Correct-Horse-9-battery", client: "mobile" });
    expect(other.status).toBe(200);
    const otherToken = other.body.token as string;
    expect(otherToken).not.toBe(token);

    expect((await me(token)).status).toBe(200);
    expect((await request(app).post("/api/auth/logout").set("Authorization", `Bearer ${token}`)).status).toBe(200);
    expect((await me(token)).status).toBe(401); // a copy of the signed-out token no longer works
    expect((await me(otherToken)).status).toBe(200); // the other device is untouched

    // Signing in again afterwards works as normal.
    const again = await request(app).post("/api/auth/password").send({ email: "owner@example.com", password: "Correct-Horse-9-battery", client: "mobile" });
    expect((await me(again.body.token as string)).status).toBe(200);
  });

  it("revokes the web cookie's session too", async () => {
    const { app } = await boot();
    const login = await request(app).post("/api/auth/password").send({ email: "owner@example.com", password: "Correct-Horse-9-battery" });
    const cookie = ([] as string[]).concat(login.headers["set-cookie"] ?? []).find((c) => c.startsWith("kosh_session="))!.split(";")[0]!;
    expect((await request(app).get("/api/me").set("Cookie", cookie)).status).toBe(200);
    await request(app).post("/api/auth/logout").set("Cookie", cookie);
    expect((await request(app).get("/api/me").set("Cookie", cookie)).status).toBe(401); // replaying the old cookie fails
  });
});
