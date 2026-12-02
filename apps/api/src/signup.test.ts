import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Express } from "express";

/** config.ts reads the environment once at import, so each case builds a fresh module graph. */
async function bootWith(env: Record<string, string | undefined>): Promise<Express> {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v as string);
  vi.stubEnv("DATA_DIR", mkdtempSync(join(tmpdir(), "kosh-signup-")));
  const { initStore } = await import("./db/index.js");
  await initStore();
  const { createApp } = await import("./app.js");
  return createApp();
}

const register = (app: Express, email: string) =>
  request(app).post("/api/auth/register").send({ email, password: "Correct-Horse-9-battery", name: "Test" });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sign-up options", () => {
  it("reports open sign-up and no GitHub by default", async () => {
    const app = await bootWith({ ALLOW_SIGNUP: undefined, GITHUB_CLIENT_ID: "", GITHUB_CLIENT_SECRET: "" });
    const res = await request(app).get("/api/auth/options");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ signup: true, github: false, password: true });
  });

  it("closes POST /auth/register when ALLOW_SIGNUP=0", async () => {
    const app = await bootWith({ ALLOW_SIGNUP: "0" });
    expect((await request(app).get("/api/auth/options")).body.signup).toBe(false);
    const res = await register(app, "stranger@example.com");
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
  });
});

describe("first-account admin bootstrap", () => {
  it("still makes the first account admin when no operator admin is configured", async () => {
    const app = await bootWith({ ALLOW_SIGNUP: "1", ADMIN_EMAIL: "", ADMIN_PASSWORD: "", KOSH_ADMIN_LOGIN: "", ALLOWED_GITHUB_LOGINS: "" });
    const res = await register(app, "first@example.com");
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("admin");
  });

  it("never hands admin to a random first sign-up when the operator admin can sign in", async () => {
    const app = await bootWith({ ALLOW_SIGNUP: "1", ADMIN_EMAIL: "owner@example.com", ADMIN_PASSWORD: "Owner-Secret-77-pass", KOSH_ADMIN_LOGIN: "" });
    const res = await register(app, "visitor@example.com");
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe("user");
  });
});
