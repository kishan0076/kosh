import { getStore } from "../db/index.js";
import { logger } from "../logger.js";
import { sessionClaims } from "./jwt.js";

/** Session revocation. Session tokens are stateless JWTs that live 30 days, so before this a copy of one
 *  (from a lost phone, a log, a shared screen) kept working after the user signed out. Logout now records
 *  the token's id here until the token would have expired anyway; auth/middleware.ts treats a revoked
 *  token as signed out. Only the token being signed out is revoked, not the user's other devices. */

const SWEEP_EVERY_MS = 60 * 60 * 1000;
let lastSweep = 0;

export async function revokeSession(token: string): Promise<void> {
  const claims = await sessionClaims(token);
  if (!claims?.jti) return; // already invalid, or minted before revocation existed (it still lapses on expiry)
  const store = getStore();
  if (!(await store.revokedSessions.findById(claims.jti))) {
    const expiresAt = new Date((claims.exp ?? Math.floor(Date.now() / 1000) + 30 * 86_400) * 1000).toISOString();
    await store.revokedSessions.create({ id: claims.jti, userId: claims.uid, expiresAt, createdAt: new Date().toISOString() });
  }
  void sweepExpired();
}

export async function isSessionRevoked(jti: string | undefined): Promise<boolean> {
  if (!jti) return false;
  return (await getStore().revokedSessions.findById(jti)) !== null;
}

/** Drop records whose token has expired on its own (it can't be used anyway), at most once an hour. */
async function sweepExpired(): Promise<void> {
  if (Date.now() - lastSweep < SWEEP_EVERY_MS) return;
  lastSweep = Date.now();
  try {
    const now = new Date().toISOString(); // ISO-8601 UTC strings sort chronologically
    const coll = getStore().revokedSessions;
    for (const doc of await coll.find({})) if (doc.expiresAt < now) await coll.deleteById(doc.id);
  } catch (err) {
    logger.warn({ err }, "revoked-session sweep failed");
  }
}
