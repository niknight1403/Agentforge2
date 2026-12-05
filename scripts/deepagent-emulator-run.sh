#!/usr/bin/env bash
# The emulator action starts a separate shell per script line. Keep this
# authenticated fixture, including its non-exported session, in one process.
set -euo pipefail
umask 077
: "${RUNNER_TEMP:?temporary CI directory required}"
session_file="$RUNNER_TEMP/emulator-session"
test -s "$session_file"
session="$(cat "$session_file")"
[[ "$session" =~ ^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$ ]] || {
  echo "Missing or malformed local emulator session." >&2
  exit 1
}
prefs="$(mktemp "$RUNNER_TEMP/vf-settings.XXXXXX")"
cleanup() {
  rm -f -- "$prefs"
  adb shell rm -f /data/local/tmp/vf_settings.xml >/dev/null 2>&1 || true
}
trap cleanup EXIT
printf '%s%s%s\n' '<?xml version="1.0" encoding="utf-8" standalone="yes" ?><map><string name="base_url">http://127.0.0.1:12222</string><string name="api_token">' "$session" '</string></map>' > "$prefs"
adb reverse tcp:12222 tcp:12222
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell run-as dev.villaforge.app mkdir -p shared_prefs
adb push "$prefs" /data/local/tmp/vf_settings.xml
adb shell run-as dev.villaforge.app cp /data/local/tmp/vf_settings.xml shared_prefs/vf_settings.xml
adb shell rm -f /data/local/tmp/vf_settings.xml
adb shell am start -W -n dev.villaforge.app/.ui.MainActivity
python3 scripts/deepagent-emulator-smoke.py
# Read full fixture response before asserting to avoid pipefail/SIGPIPE.
body="$(curl -fsS -H "Authorization: Bearer $session" http://127.0.0.1:12222/api/deep/projects/1)"
grep -q -F 'E2E-Chatcheck-2026' <<< "$body"
