#!/usr/bin/env bash
set -euo pipefail
package=de.swarmops.observer.preview
adb install apk/Swarm-Ops-preview.apk
adb logcat -c
adb shell am start -W -n "$package/de.swarmops.observer.MainActivity" | tee launch.txt
grep -q 'Status: ok' launch.txt
ready=0
for attempt in $(seq 1 15); do
  adb shell rm -f /sdcard/swarm-ops.xml || true
  if adb shell uiautomator dump /sdcard/swarm-ops.xml && adb pull /sdcard/swarm-ops.xml window.xml; then
    if grep -q "$package" window.xml && grep -q 'Swarm Ops' window.xml && grep -q 'Kennzahlen' window.xml && grep -q 'Prüfung starten' window.xml; then
      ready=1
      break
    fi
  fi
  sleep 3
done
adb shell dumpsys activity activities > activity.txt || true
adb exec-out screencap -p > screen.png || true
adb logcat -d -b crash > crash.txt
adb logcat -d -t 1000 > logcat.txt || true
if grep -q "$package" crash.txt; then exit 1; fi
test "$ready" -eq 1 || { echo 'Swarm Ops UI did not become ready'; exit 1; }
