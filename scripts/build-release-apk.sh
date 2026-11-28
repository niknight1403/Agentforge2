#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

: "${ANDROID_RELEASE_KEYSTORE_BASE64:?Missing ANDROID_RELEASE_KEYSTORE_BASE64}"
: "${ANDROID_RELEASE_KEYSTORE_PASSWORD:?Missing ANDROID_RELEASE_KEYSTORE_PASSWORD}"
: "${ANDROID_RELEASE_KEY_ALIAS:?Missing ANDROID_RELEASE_KEY_ALIAS}"
: "${ANDROID_RELEASE_KEY_PASSWORD:?Missing ANDROID_RELEASE_KEY_PASSWORD}"
: "${ANDROID_HOME:?Android SDK location ANDROID_HOME is required}"
command -v gradle >/dev/null
command -v keytool >/dev/null

# Never write the production keystore into the checkout or pass passwords as
# Gradle command-line arguments. Cleanup runs on both success and failure.
signing_dir="$(mktemp -d)"
trap 'rm -f "$signing_dir/release.jks"; rmdir "$signing_dir"' EXIT
umask 077
export ANDROID_RELEASE_KEYSTORE_PATH="$signing_dir/release.jks"
printf '%s' "$ANDROID_RELEASE_KEYSTORE_BASE64" | base64 --decode > "$ANDROID_RELEASE_KEYSTORE_PATH"
test -s "$ANDROID_RELEASE_KEYSTORE_PATH"

npm ci --no-audit --no-fund
npm run check:all
gradle :app:lintDebug :app:testDebugUnitTest :app:assembleRelease --no-daemon --stacktrace
apk="$ROOT_DIR/app/build/outputs/apk/release/app-release.apk"
test -s "$apk"
apksigner="$(find "$ANDROID_HOME/build-tools" -type f -name apksigner | sort -V | tail -n 1)"
test -x "$apksigner"
signature="$("$apksigner" verify --verbose --print-certs "$apk")"
actual="$(printf '%s\n' "$signature" | sed -nE 's/^.*certificate SHA-256 digest: ([0-9a-fA-F]{64})[[:space:]]*$/\1/p' | tr '[:upper:]' '[:lower:]')"
expected="$(keytool -exportcert -keystore "$ANDROID_RELEASE_KEYSTORE_PATH" -alias "$ANDROID_RELEASE_KEY_ALIAS" -storepass:env ANDROID_RELEASE_KEYSTORE_PASSWORD | sha256sum | awk '{print $1}')"
if [[ -z "$actual" ]] || ! printf '%s\n' "$actual" | awk -v expected="$expected" '$0 != expected { bad = 1 } END { exit bad }'; then
  echo 'ERROR: APK signature does not match the configured release keystore.' >&2
  printf 'APK certificate digest: %s\nKeystore certificate digest: %s\n' "${actual:-unavailable}" "$expected" >&2
  printf '%s\n' "$signature" >&2
  exit 1
fi
echo "Signed release APK: $apk"
sha256sum "$apk"
