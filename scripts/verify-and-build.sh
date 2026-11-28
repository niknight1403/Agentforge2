#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# This is a review aid, not proof that every integration is live. Some matches
# are legitimate validation expressions or user-facing field names.
echo 'Scanning production sources for markers requiring manual review...'
if grep -RInE '\b(TODO|FIXME|mockResponse|fakeData|simulateBuild)\b' server src app/src \
    --exclude-dir=tests --exclude-dir=test --exclude='*.test.*' --exclude='*.spec.*'; then
  echo 'Review the matches above; this scan cannot certify the absence of stubs.'
fi

# The Android project is at the repository root and uses system Gradle 9.8.2.
# check:all includes the Hub tests and web build plus the core, runtime and
# pilot checks. A failure must never be hidden by a fallback command.
npm ci --no-audit --no-fund
npm run check:all

if ! command -v gradle >/dev/null 2>&1; then
  echo 'ERROR: Gradle 9.8.2 is required; see .github/workflows/android-check.yml.' >&2
  exit 1
fi
gradle :app:lintDebug :app:testDebugUnitTest :app:assembleDebug --no-daemon --stacktrace
apk="$ROOT_DIR/app/build/outputs/apk/debug/app-debug.apk"
if [[ ! -s "$apk" ]]; then
  echo 'ERROR: Android debug APK is missing or empty.' >&2
  exit 1
fi
echo "Debug APK: $apk"
sha256sum "$apk"
