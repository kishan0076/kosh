# Kosh mobile app — the `mobile-app` branch

| | |
|---|---|
| **Web app + API** | https://kosh-07w2.onrender.com — Render web service `kosh` (free plan, Singapore) |
| **Android APK** | https://kosh-apk.onrender.com — Render static site `kosh-apk`; direct file: `/kosh.apk` |
| Both deploy from | branch `mobile-app`, automatically on every commit |

Background, architecture and the original responsiveness audit: [MOBILE.md](MOBILE.md).

## What this branch adds

**Every screen size.** All 25 routes were swept at 320×640, 360×800, 412×915, 800×360 (phone landscape),
768×1024, 1024×768 and 1440×900: no horizontal overflow and no console/CSP errors at any of them.

- **Bottom tab bar** on phones and tablets (`components/layout/BottomNav.tsx`): Home · Library · **+ Add** ·
  Inbox (with count) · More (the full drawer). It replaces hamburger-only navigation below the `lg` sidebar
  breakpoint, lights up the section you're in, steps aside while the keyboard is up, and stays off on phone
  landscape and on editor screens with their own action bar. Bottom bars and toasts sit above it (`--tabbar-h`).
- **Touch polish**: no grey tap flash, no long-press callout or text selection on app chrome, contained scroll
  chaining, the ⌘K shortcut hint hidden on touch screens.
- **Faster start**: route-level code splitting — the startup chunk went from 1,216 KB to 608 KB (349 → 189 KB
  gzipped); other pages load on first visit behind their skeleton and are warmed when idle (not on Data
  Saver / 2G). A stale chunk after a redeploy triggers one clean reload.
- **Free-hosting cold starts**: a sleeping Render instance can take up to a minute to answer. Until the first
  load succeeds, the app retries on its own for 75 s under a "Waking up the server…" notice instead of
  showing the offline error after the 10 s timeout.

**Native Android shell** (`android/app/src/main/java/com/kosh/app/`):

- **Edge-to-edge done right.** Android 15+ forces SDK-35 apps under the system bars and Capacitor 7 leaves its
  WebView there by default, hiding the top bar behind the clock. `MainActivity` keeps the WebView inside the
  status/navigation bars, the display cutout **and the keyboard** on every Android version.
- **Bars match the app**: painted in the app background with light/dark icons, following the in-app theme
  (Settings → Appearance) through the small `SystemUi` plugin.
- **Branded launch**: Android 12+ splash API (compat back to 6.0) held until the bundle has loaded (max 2.5 s);
  no white flash. **Kosh launcher icon** (adaptive, with an Android 13 themed layer).
- **Native Back**: closes the dialog/menu/sheet/palette/drawer on top first, then goes back; on Home it sends
  the app to the background.

**API / deploy:**

- In production the API also serves the built web app (`apps/api/src/web.ts`): one URL, first-party session
  cookie, no CORS on the web path, immutable caching for fingerprinted assets, the `_headers` CSP on pages.
- Fixed a production blocker: `node dist/server.js` crashed with `ERR_MODULE_NOT_FOUND` because
  `@kosh/shared` ships TypeScript source and was left external; it is now bundled (`apps/api/tsup.config.ts`).
- `ALLOW_SIGNUP=0` closes self-service sign-up; `GET /api/auth/options` tells the sign-in screen which methods
  exist (`apps/api/src/auth/options.ts`). When an operator admin can sign in, the first self-registered account
  is no longer promoted to admin — on an empty store (every restart of the in-memory store) that could be any
  visitor.

## The web service (`kosh`)

| Setting | Value |
|---|---|
| Build | `npm ci --include=dev && npx turbo run build --filter=@kosh/api --filter=@kosh/web` |
| Start | `node apps/api/dist/server.js` |
| Node | 22 (`.node-version`) |
| Environment | `NODE_ENV=production`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `DEV_LOGIN=0`, `ALLOW_SIGNUP=0`, `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, `ADMIN_NAME`, `APP_URL` = `API_URL` = the service URL, `VITE_API_URL` = the service URL + `/api` |

Sign in with `ADMIN_EMAIL` and its password. To change the password, set `ADMIN_PASSWORD` (plaintext) on the
service and delete `ADMIN_PASSWORD_HASH`, or put a new hash there (see `.env.example`). Set `ALLOW_SIGNUP=1`
to let other people create accounts.

> **Data is temporary until a database is connected.** Without `MONGODB_URI` the API keeps data in its
> in-memory/JSON store on Render's ephemeral disk, which is wiped whenever the free instance restarts or
> sleeps (~15 idle minutes). Create a free MongoDB Atlas cluster ([MONGODB_ATLAS_SETUP.md](MONGODB_ATLAS_SETUP.md)),
> add `MONGODB_URI` to the service and redeploy — the APK needs no rebuild. Uploads and Secure Vault blobs
> likewise need R2 (`R2_*`, `VAULT_R2_BUCKET`) to survive restarts.

## The APK builder (`kosh-apk`)

A Render static site runs [`scripts/render-build-apk.sh`](../scripts/render-build-apk.sh) (publish directory
`apk-site`): it installs JDK 21 and the Android SDK, then runs the same pipeline as the GitHub workflow —
`npm ci` → `vite build` with `VITE_API_URL` → `cap sync android` → `gradlew assembleRelease` — and publishes
`kosh.apk`, `version.json` and a download page. Every build gets a higher `versionCode`, so a new APK installs
over the old one and keeps you signed in.

**Signing.** Android only installs an update signed with the same key as the installed app, so the key
must never change. Set `KOSH_SIGNING_SEED` on the static site (Render's **Generate** button makes a good
value) and every build derives the same key from it ([`scripts/signing-key-from-seed.mjs`](../scripts/signing-key-from-seed.mjs));
keep it secret and never change it, it *is* the signing key. Without a seed the key lives in Render's build
cache, and a cleared or failed cache download makes a new one (it happened once already); the build then
refuses to publish an APK whose key differs from the live download instead of one phones can't install.
For a keystore you manage yourself (needed for the Play Store), set `KOSH_KEYSTORE_B64` (`base64 -w0 your.jks`),
`KOSH_KEYSTORE_PASSWORD`, `KOSH_KEY_ALIAS` and `KOSH_KEY_PASSWORD` instead. `KOSH_ALLOW_NEW_SIGNING_KEY=1`
lets one build switch keys on purpose (everyone reinstalls once).

**Why Render and not GitHub Actions?** `.github/workflows/android.yml` still works for `main` (set the
`MOBILE_API_URL` variable). Building `mobile-app` there needs a workflow change, and the GitHub connection used
to create this branch is not allowed to edit workflow files. To switch later, add `mobile-app` to the
workflow's `branches` and set `MOBILE_API_URL` to `https://kosh-07w2.onrender.com/api`.
