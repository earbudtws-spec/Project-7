#!/usr/bin/env bash
# Installs the APK on a running emulator and checks that the editor starts.
adb install FormForge.apk || exit 1
adb logcat -c
adb shell am start -W -n io.github.formforge/.MainActivity
ok=0
for _ in $(seq 1 45); do
  sleep 4
  if adb logcat -d -s FormForge:I | grep -q 'FormForge ready'; then ok=1; break; fi
done
sleep 5
adb exec-out screencap -p > screen.png
adb logcat -d | grep -iE 'FormForge|chromium|AndroidRuntime' > app.log
cat app.log | tail -60
[ "$ok" = 1 ] || { echo 'The editor did not start'; exit 1; }
