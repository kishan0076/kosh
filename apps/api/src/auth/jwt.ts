import { randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { config } from "../config.js";

const secret = new TextEncoder().encode(config.jwtSecret);
const ALG = "HS256";

/** Each session gets its own id (`jti`), so logging out can revoke exactly that token (auth/revocation.ts)
 *  without signing the user out of their other devices. */
export async function signSession(userId: string): Promise<string> {
  return new SignJWT({ uid: userId, typ: "session" })
    .setProtectedHeader({ alg: ALG })
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(secret);
}

export interface SessionClaims {
  uid: string;
  /** Absent on tokens minted before revocation existed; those simply lapse at their 30-day expiry. */
  jti?: string;
  /** Expiry, in seconds since the epoch. */
  exp?: number;
}

/** Signature, expiry and token type only — revocation is checked by the caller (auth/middleware.ts). */
export async function sessionClaims(token: string): Promise<SessionClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: [ALG] });
    // Token-type isolation: a purpose-scoped token (e.g. an OAuth `state`, which is deliberately
    // placed in a URL) must NEVER be promotable to a session credential. Only accept session tokens.
    if (payload.purpose !== undefined) return null;
    if (typeof payload.uid !== "string") return null;
    return { uid: payload.uid, jti: typeof payload.jti === "string" ? payload.jti : undefined, exp: payload.exp };
  } catch {
    return null;
  }
}

export async function verifySession(token: string): Promise<string | null> {
  return (await sessionClaims(token))?.uid ?? null;
}

export const SESSION_COOKIE = "kosh_session";

/** Sign a short-lived, purpose-scoped token for an OAuth `state` (CSRF binding to the user).
 *  `from` optionally records where the flow began, so the callback can return there. `client: "mobile"`
 *  marks a flow started by the native app (the callback then returns via the app's deep link instead
 *  of the web URL). `ttl` defaults to 10 minutes. */
export async function signState(userId: string, purpose: string, from?: string, opts: { client?: "mobile"; ttl?: string } = {}): Promise<string> {
  return new SignJWT({ uid: userId, purpose, ...(from ? { from } : {}), ...(opts.client ? { client: opts.client } : {}) })
    .setProtectedHeader({ alg: ALG })
    .setIssuedAt()
    .setExpirationTime(opts.ttl ?? "10m")
    .sign(secret);
}

/** Verify an OAuth `state` token; returns the bound userId (+ optional `from` / `client`) only if the
 *  purpose matches. */
export async function verifyState(token: string, purpose: string): Promise<{ uid: string; from?: string; client?: "mobile" } | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: [ALG] });
    if (payload.purpose !== purpose || typeof payload.uid !== "string") return null;
    return {
      uid: payload.uid,
      from: typeof payload.from === "string" ? payload.from : undefined,
      client: payload.client === "mobile" ? "mobile" : undefined,
    };
  } catch {
    return null;
  }
}
