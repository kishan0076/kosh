#!/usr/bin/env bash
# Builds the Kosh Android APK on a Render *static site* and publishes it with a small download page:
#   https://<static-site>.onrender.com/            → download page (version, size, SHA-256, how to install)
#   https://<static-site>.onrender.com/kosh.apk    → the APK
#
# Render's build image has Node but no Java or Android SDK, so this installs a JDK 21 and the SDK
# command-line tools, then runs the same pipeline as .github/workflows/android.yml:
#   npm ci → vite build (VITE_API_URL) → cap sync android → gradlew assemble{Release|Debug}
#
# Environment (set on the Render static site — never in the repo):
#   VITE_API_URL            the API the app talks to, e.g. https://kosh-07w2.onrender.com/api   (required)
#   KOSH_SIGNING_SEED       long random secret; the signing key is derived from it, so every build is
#                           signed with the same key and installs over the last (Render: "Generate")
#   KOSH_KEYSTORE_B64       base64 of YOUR release keystore (PKCS12)   ┐ optional, instead of the seed:
#   KOSH_KEYSTORE_PASSWORD  keystore password                          │ all four → the APK is signed with
#   KOSH_KEY_ALIAS          key alias                                  │ your own key (e.g. for Play Store)
#   KOSH_KEY_PASSWORD       key password                               ┘
# With neither, a key kept in Render's build cache is used, which changes if that cache is ever lost.
#
# Render build settings: build command `bash scripts/render-build-apk.sh`, publish directory `apk-site`.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/apk-site"
TOOLS="${XDG_CACHE_HOME:-$HOME/.cache}/kosh-android"   # reused when the build cache survives
BUILD_TOOLS="35.0.0"
CMDLINE_TOOLS_ZIP="commandlinetools-linux-11076708_latest.zip"

log() { printf '\n==> %s\n' "$*"; }
unzip_to() { # unzip <zip> <dir>, without assuming `unzip` is installed
  if command -v unzip >/dev/null 2>&1; then unzip -q "$1" -d "$2"; else python3 -m zipfile -e "$1" "$2"; fi
}

: "${VITE_API_URL:?Set VITE_API_URL on the Render static site (e.g. https://kosh-07w2.onrender.com/api)}"
export VITE_API_URL
mkdir -p "$TOOLS" "$OUT"

log "JDK 21"
if [ ! -x "$TOOLS/jdk/bin/java" ]; then
  rm -rf "$TOOLS/jdk" && mkdir -p "$TOOLS/jdk"
  curl -fsSL "https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse" \
    | tar -xz -C "$TOOLS/jdk" --strip-components=1
fi
export JAVA_HOME="$TOOLS/jdk"
export PATH="$JAVA_HOME/bin:$PATH"
java -version 2>&1 | head -1

log "Android SDK (platform 35, build-tools $BUILD_TOOLS)"
export ANDROID_HOME="$TOOLS/android-sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
SDKMANAGER="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"
if [ ! -x "$SDKMANAGER" ]; then
  rm -rf "$ANDROID_HOME/cmdline-tools" /tmp/kosh-cmdline-tools && mkdir -p "$ANDROID_HOME/cmdline-tools"
  curl -fsSL -o /tmp/kosh-cmdline-tools.zip "https://dl.google.com/android/repository/$CMDLINE_TOOLS_ZIP"
  unzip_to /tmp/kosh-cmdline-tools.zip /tmp/kosh-cmdline-tools
  mv /tmp/kosh-cmdline-tools/cmdline-tools "$ANDROID_HOME/cmdline-tools/latest"
  chmod +x "$ANDROID_HOME/cmdline-tools/latest/bin/"*
fi
(yes || true) | "$SDKMANAGER" --licenses >/dev/null
"$SDKMANAGER" "platforms;android-35" "build-tools;$BUILD_TOOLS" "build-tools;34.0.0" >/tmp/kosh-sdkmanager.log \
  || { tail -40 /tmp/kosh-sdkmanager.log; exit 1; }

log "Web bundle → Capacitor (API: $VITE_API_URL)"
cd "$ROOT"
npm ci --include=dev --no-audit --no-fund
(cd apps/web && npx vite build && npx cap sync android)

log "Signing + version"
# Minutes since 2026-01-01 UTC: always increasing, so every build installs as an update over the last.
export KOSH_VERSION_CODE=$(( ($(date -u +%s) - 1767225600) / 60 ))
export KOSH_VERSION_NAME="1.1.$KOSH_VERSION_CODE"
VARIANT=release
if [ -n "${KOSH_KEYSTORE_B64:-}" ] && [ -n "${KOSH_KEYSTORE_PASSWORD:-}" ] && [ -n "${KOSH_KEY_ALIAS:-}" ] && [ -n "${KOSH_KEY_PASSWORD:-}" ]; then
  printf '%s' "$KOSH_KEYSTORE_B64" | base64 -d > /tmp/kosh-release.jks
  export KOSH_KEYSTORE_FILE=/tmp/kosh-release.jks
  KEY_SOURCE="keystore"
elif [ -n "${KOSH_SIGNING_SEED:-}" ]; then
  # The same seed always derives the same key (scripts/signing-key-from-seed.mjs), so every APK installs
  # over the previous one, whatever happens to the build machine or its cache.
  SEED_DIR="$(mktemp -d)"
  node "$ROOT/scripts/signing-key-from-seed.mjs" "$SEED_DIR"
  openssl pkcs12 -export -inkey "$SEED_DIR/key.pem" -in "$SEED_DIR/cert.pem" -name kosh -out "$SEED_DIR/kosh.p12" -passout pass:kosh-seed-key
  rm -f "$SEED_DIR/key.pem"
  export KOSH_KEYSTORE_FILE="$SEED_DIR/kosh.p12" KOSH_KEYSTORE_PASSWORD=kosh-seed-key KOSH_KEY_ALIAS=kosh KOSH_KEY_PASSWORD=kosh-seed-key
  KEY_SOURCE="seed"
else
  # Neither: keep a generated key in Render's build cache. It usually survives between builds, but a
  # cleared or failed cache download means a new key (the guard below then stops the publish).
  CACHED_KS="$TOOLS/kosh-build-cache-key.jks"
  if [ ! -f "$CACHED_KS" ]; then
    keytool -genkeypair -keystore "$CACHED_KS" -storetype PKCS12 -alias kosh -keyalg RSA -keysize 2048 \
      -validity 10000 -storepass kosh-cache-key -keypass kosh-cache-key -dname "CN=Kosh, O=Kosh, C=IN" >/dev/null 2>&1
  fi
  export KOSH_KEYSTORE_FILE="$CACHED_KS" KOSH_KEYSTORE_PASSWORD=kosh-cache-key KOSH_KEY_ALIAS=kosh KOSH_KEY_PASSWORD=kosh-cache-key
  KEY_SOURCE="build-cache"
  echo "WARNING: no KOSH_SIGNING_SEED; signing with a key from the build cache, which can change."
fi
CERT_SHA="$(keytool -list -v -keystore "$KOSH_KEYSTORE_FILE" -storepass "$KOSH_KEYSTORE_PASSWORD" -alias "$KOSH_KEY_ALIAS" 2>/dev/null \
  | awk -F': ' '/SHA256:/ && !s { s = $2 } END { print s }')"
echo "versionCode $KOSH_VERSION_CODE, versionName $KOSH_VERSION_NAME, signed with the $KEY_SOURCE key ($CERT_SHA)"

# Never publish an APK that can't update the one people already have installed: compare the key with the
# live download's. Moving from the build-cache key to a stable one (seed / keystore) is allowed: phones
# reinstall once. Any other change needs KOSH_ALLOW_NEW_SIGNING_KEY=1 for that build.
LIVE="$(curl -fsSL --max-time 15 "${RENDER_EXTERNAL_URL:-http://invalid}/version.json" 2>/dev/null || true)"
LIVE_CERT="$(printf '%s' "$LIVE" | sed -n 's/.*"signingCert":"\([^"]*\)".*/\1/p')"
LIVE_SOURCE="$(printf '%s' "$LIVE" | sed -n 's/.*"signingSource":"\([^"]*\)".*/\1/p')"
if [ -n "$LIVE_CERT" ] && [ "$LIVE_CERT" != "$CERT_SHA" ]; then
  if [ "${LIVE_SOURCE:-build-cache}" = "build-cache" ] && [ "$KEY_SOURCE" != "build-cache" ]; then
    echo "Signing key changes from the build-cache key to the $KEY_SOURCE key: installed apps need one reinstall."
  elif [ "${KOSH_ALLOW_NEW_SIGNING_KEY:-}" != "1" ]; then
    echo "ERROR: this APK would be signed with a different key ($CERT_SHA) than the live one ($LIVE_CERT),"
    echo "so installed apps could not update. Restore the previous KOSH_SIGNING_SEED / KOSH_KEYSTORE_* (or set"
    echo "KOSH_SIGNING_SEED if it isn't), or set KOSH_ALLOW_NEW_SIGNING_KEY=1 for one build to switch on purpose."
    exit 1
  fi
fi

log "Gradle assemble ($VARIANT)"
cd "$ROOT/apps/web/android"
export GRADLE_USER_HOME="$TOOLS/gradle"   # Gradle itself + downloaded dependencies, kept in the build cache
chmod +x gradlew
TASK="assemble$(tr '[:lower:]' '[:upper:]' <<< "${VARIANT:0:1}")${VARIANT:1}"
./gradlew "$TASK" --no-daemon --stacktrace -Dorg.gradle.jvmargs=-Xmx1536m
APK="$(ls app/build/outputs/apk/$VARIANT/*.apk | head -1)"
cp "$APK" "$OUT/kosh.apk"

log "Verify"
BT="$ANDROID_HOME/build-tools/$BUILD_TOOLS"
"$BT/aapt2" dump badging "$OUT/kosh.apk" | grep -E "^(package|sdkVersion|targetSdkVersion|application-label|launchable-activity)" || true
"$BT/apksigner" verify --print-certs "$OUT/kosh.apk" | grep -E "Signer #1 certificate (DN|SHA-256)" || true
SHA="$(sha256sum "$OUT/kosh.apk" | cut -d' ' -f1)"
SIZE_MB="$(awk -v b="$(stat -c %s "$OUT/kosh.apk")" 'BEGIN { printf "%.1f", b / 1048576 }')"
BUILT="$(date -u '+%Y-%m-%d %H:%M UTC')"
COMMIT="${RENDER_GIT_COMMIT:-$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)}"
echo "kosh.apk: $SIZE_MB MB, sha256 $SHA"

printf '{"versionCode":%s,"versionName":"%s","variant":"%s","sha256":"%s","sizeMB":%s,"built":"%s","commit":"%s","api":"%s","signingCert":"%s","signingSource":"%s"}\n' \
  "$KOSH_VERSION_CODE" "$KOSH_VERSION_NAME" "$VARIANT" "$SHA" "$SIZE_MB" "$BUILT" "${COMMIT:0:7}" "$VITE_API_URL" "$CERT_SHA" "$KEY_SOURCE" > "$OUT/version.json"

cat > "$OUT/index.html" <<HTML
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="theme-color" content="#0B1120" />
<title>Kosh for Android</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px;
         background: #0b1120; color: #e6e9f2; font: 15px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { width: 100%; max-width: 420px; }
  .mark { width: 64px; height: 64px; border-radius: 18px; background: #4f46e5; display: grid; place-items: center; }
  h1 { font-size: 26px; margin: 20px 0 4px; letter-spacing: -0.02em; }
  p { margin: 0; color: #9aa3b8; }
  a.btn { display: flex; align-items: center; justify-content: center; gap: 10px; margin: 24px 0 12px; padding: 16px;
          border-radius: 14px; background: #4f46e5; color: #fff; font-weight: 600; font-size: 17px; text-decoration: none; }
  a.btn:active { transform: scale(0.98); }
  ol { margin: 20px 0 0; padding-left: 20px; color: #c3c9d8; }
  li { margin: 6px 0; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; margin: 24px 0 0; padding: 14px 16px;
       border: 1px solid #1e2740; border-radius: 12px; font-size: 13px; }
  dt { color: #7d869c; } dd { margin: 0; overflow-wrap: anywhere; font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
</style>
</head>
<body>
<main>
  <div class="mark"><svg width="34" height="34" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M11 8v16M11 16l8-8M11 16l8 8" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
  <h1>Kosh for Android</h1>
  <p>Your links, repos, skills and prompts — the same vault as on the web.</p>
  <a class="btn" href="kosh.apk" download="kosh.apk">Download APK · $SIZE_MB MB</a>
  <ol>
    <li>Tap <b>Download</b>, then open <b>kosh.apk</b> from the notification or your Downloads.</li>
    <li>If asked, allow <b>Install unknown apps</b> for your browser, then go back and tap <b>Install</b>.</li>
    <li>Newer builds install over older ones — you stay signed in.</li>
  </ol>
  <dl>
    <dt>Version</dt><dd>$KOSH_VERSION_NAME ($VARIANT)</dd>
    <dt>Built</dt><dd>$BUILT · ${COMMIT:0:7}</dd>
    <dt>Server</dt><dd>$VITE_API_URL</dd>
    <dt>SHA-256</dt><dd>$SHA</dd>
    <dt>Signed by</dt><dd>${CERT_SHA:0:23}…</dd>
  </dl>
</main>
</body>
</html>
HTML

log "Done — published apk-site/ (index.html, kosh.apk, version.json)"
