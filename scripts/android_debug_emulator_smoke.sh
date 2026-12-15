#!/usr/bin/env bash
# Keep stateful ADB commands in one shell (the runner action splits script lines).
set -euo pipefail
test -z "$(adb shell pm list packages dev.villaforge.app | tr -d '\r')"
adb install apk/app-debug.apk
installed="$(adb shell pm path dev.villaforge.app | tr -d '\r')"
printf '%s\n' "$installed" | tee installed-package-path.txt | grep -Eq '^package:/data/app/.+/base\.apk$'
adb pull "${installed#package:}" installed-debug.apk
python3 -B scripts/android_debug_provenance.py installed-debug.apk "$GITHUB_SHA" apk-evidence/debug-apk-evidence.json > emulator-apk-evidence.json
adb logcat -c
adb shell am start -W -n dev.villaforge.app/.ui.MainActivity | tee launch.txt
grep -q 'Status: ok' launch.txt
sleep 15
adb shell pidof dev.villaforge.app
adb shell uiautomator dump /sdcard/agentforge-window.xml
adb pull /sdcard/agentforge-window.xml window.xml
adb shell screencap -p /sdcard/agentforge-screen.png
adb pull /sdcard/agentforge-screen.png screen.png
adb logcat -d -b crash > crash.txt
if grep -q 'Process: dev.villaforge.app' crash.txt; then exit 1; fi
