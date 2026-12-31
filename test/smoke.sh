#!/usr/bin/env bash
# Installs the APK on a running emulator and checks that the editor starts.
# A freshly booted emulator can stall on install, so wait for the package manager and retry.
for try in 1 2 3; do
  timeout 60 adb shell pm path android >/dev/null 2>&1
  echo "install attempt $try"
  timeout 120 adb install -r FormForge.apk && break
  [ "$try" = 3 ] && { echo 'Could not install the APK'; exit 1; }
  sleep 20
done
adb logcat -c
timeout 90 adb shell am start -W -n io.github.formforge/.MainActivity
ok=0
for _ in $(seq 1 45); do
  sleep 4
  if adb logcat -d -s FormForge:I | grep -q 'FormForge ready'; then ok=1; break; fi
  adb logcat -d -s FormForge:I | grep -q 'needs a newer WebView' && break
done
sleep 5
adb exec-out screencap -p > screen.png
adb logcat -d | grep -E ' FormForge|AndroidRuntime' > app.log
cat app.log | tail -60
grep -q 'FATAL EXCEPTION' app.log && { echo 'The app crashed'; exit 1; }
[ "$ok" = 1 ] && { echo 'Editor started'; exit 0; }
# The factory WebView in the Android 10 image is too old; the app must say so instead of failing silently.
[ "$1" = 29 ] && grep -q 'FormForge needs a newer WebView' app.log && { echo 'Android 10: app launched and asked for a WebView update'; exit 0; }
echo 'The editor did not start'; exit 1
