#!/usr/bin/env node
// Derives the Android signing key from a secret seed, so every APK build is signed with the same key
// no matter what happens to the build machine or its cache (Android only installs an update signed with
// the same key as the installed app).
//
//   KOSH_SIGNING_SEED=<long random secret> node scripts/signing-key-from-seed.mjs <out-dir>
//
// Writes <out-dir>/key.pem (PKCS#8) and <out-dir>/cert.pem: a 2048-bit RSA key and a self-signed
// certificate (CN=Kosh, O=Kosh, C=IN, valid 2026-2076). The same seed always yields byte-identical
// output: primes come from an HMAC-SHA256 stream keyed by the seed, and the certificate has fixed dates
// and a PKCS#1 v1.5 signature, which is deterministic. Keep the seed secret: it IS the signing key.
// No dependencies beyond Node itself.
import { createHmac, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const seed = process.env.KOSH_SIGNING_SEED ?? "";
const outDir = process.argv[2];
if (!outDir) throw new Error("usage: node signing-key-from-seed.mjs <out-dir>");
if (seed.length < 16) throw new Error("KOSH_SIGNING_SEED must be at least 16 characters (use a long random value)");

// Deterministic byte stream: HMAC-SHA256(seed, label/counter) blocks.
let counter = 0;
function bytes(n) {
  const blocks = [];
  for (let have = 0; have < n; have += 32) blocks.push(createHmac("sha256", seed).update(`kosh-android-signing/v1/${counter++}`).digest());
  return Buffer.concat(blocks).subarray(0, n);
}
const big = (buf) => BigInt(`0x${buf.toString("hex")}`);
const hex = (x) => {
  const h = x.toString(16);
  return h.length % 2 ? `0${h}` : h;
};

function modPow(base, exp, mod) {
  let result = 1n;
  base %= mod;
  while (exp > 0n) {
    if (exp & 1n) result = (result * base) % mod;
    exp >>= 1n;
    base = (base * base) % mod;
  }
  return result;
}

function modInverse(a, m) {
  let [r0, r1, s0, s1] = [a % m, m, 1n, 0n];
  while (r1 !== 0n) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  if (r0 !== 1n) throw new Error("not invertible");
  return ((s0 % m) + m) % m;
}

const SMALL_PRIMES = [];
for (let n = 3; SMALL_PRIMES.length < 300; n += 2) if (SMALL_PRIMES.every((p) => n % p !== 0)) SMALL_PRIMES.push(n);
const SMALL = SMALL_PRIMES.map(BigInt);

/** Miller-Rabin with 40 rounds (error < 2^-80), bases drawn from the deterministic stream. */
function isProbablePrime(n) {
  for (const p of SMALL) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }
  for (let round = 0; round < 40; round++) {
    const a = 2n + (big(bytes(160)) % (n - 3n));
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let witness = true;
    for (let r = 1; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) {
        witness = false;
        break;
      }
    }
    if (witness) return false;
  }
  return true;
}

const E = 65537n;
function prime(bits) {
  for (;;) {
    const b = bytes(bits / 8);
    b[0] |= 0xc0; // top two bits set, so p*q has exactly 2*bits bits
    b[b.length - 1] |= 1;
    const p = big(b);
    if ((p - 1n) % E !== 0n && isProbablePrime(p)) return p;
  }
}

let p = prime(1024);
let q = prime(1024);
while (p === q || (p > q ? p - q : q - p) < 1n << 1000n) q = prime(1024);
if (p < q) [p, q] = [q, p];
const n = p * q;
const d = modInverse(E, (p - 1n) * (q - 1n));
const b64u = (x) => Buffer.from(hex(x), "hex").toString("base64url");
const privateKey = createPrivateKey({
  format: "jwk",
  key: { kty: "RSA", n: b64u(n), e: b64u(E), d: b64u(d), p: b64u(p), q: b64u(q), dp: b64u(d % (p - 1n)), dq: b64u(d % (q - 1n)), qi: b64u(modInverse(q, p)) },
});
const spki = createPublicKey(privateKey).export({ type: "spki", format: "der" });

// Minimal DER for a v1 self-signed X.509 certificate.
const length = (len) => {
  if (len < 0x80) return Buffer.from([len]);
  const out = [];
  for (let v = len; v > 0; v >>= 8) out.unshift(v & 0xff);
  return Buffer.from([0x80 | out.length, ...out]);
};
const tlv = (tag, ...parts) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), length(body.length), body]);
};
const seq = (...parts) => tlv(0x30, ...parts);
const set = (...parts) => tlv(0x31, ...parts);
const integer = (x) => {
  let b = Buffer.from(hex(x), "hex");
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
  return tlv(0x02, b);
};
const oid = (dotted) => {
  const [a, b, ...rest] = dotted.split(".").map(Number);
  const out = [40 * a + b];
  for (const v of rest) {
    const chunk = [v & 0x7f];
    for (let x = v >> 7; x > 0; x >>= 7) chunk.unshift(0x80 | (x & 0x7f));
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
};
const text = (tag, s) => tlv(tag, Buffer.from(s, "utf8"));

const name = seq(
  set(seq(oid("2.5.4.6"), text(0x13, "IN"))),
  set(seq(oid("2.5.4.10"), text(0x0c, "Kosh"))),
  set(seq(oid("2.5.4.3"), text(0x0c, "Kosh"))),
);
const sha256WithRSA = seq(oid("1.2.840.113549.1.1.11"), Buffer.from([0x05, 0x00]));
const serial = (big(bytes(16)) >> 1n) | 1n; // positive, non-zero, 127 bits
const tbs = seq(integer(serial), sha256WithRSA, name, seq(text(0x17, "260101000000Z"), text(0x18, "20760101000000Z")), name, spki);
const signature = sign("sha256", tbs, privateKey); // RSASSA-PKCS1-v1_5: deterministic
const cert = seq(tbs, sha256WithRSA, tlv(0x03, Buffer.from([0]), signature));

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "key.pem"), privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
const pem = cert.toString("base64").match(/.{1,64}/g).join("\n");
writeFileSync(join(outDir, "cert.pem"), `-----BEGIN CERTIFICATE-----\n${pem}\n-----END CERTIFICATE-----\n`);
