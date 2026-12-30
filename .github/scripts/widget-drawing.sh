#!/usr/bin/env bash
# Runs the widget drawing and resize tests on the device adb holds, from the Android project's folder,
# and brings their pictures back. The APKs are installed by hand rather than by
# `connectedDebugAndroidTest`, which removes the app, and the pictures with it, once the tests end.
set -uo pipefail

app=dev.hermesgots
./gradlew :app:assembleDebug :app:assembleDebugAndroidTest --no-daemon || exit 1
adb install -r app/build/outputs/apk/debug/app-debug.apk || exit 1
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk || exit 1
# More than once: what a sleeping phone does to a drawing doesn't show on every run.
failed=0
for run in 1 2 3; do
  said=$(adb shell am instrument -w -e class "$app.LocalWidgetWebTest,$app.WidgetResizeTest" "$app.test/androidx.test.runner.AndroidJUnitRunner")
  echo "run $run: $said"
  # `am instrument` exits 0 whatever the tests did, so its own words are the verdict.
  grep -q '^OK (' <<< "$said" || failed=$((failed + 1))
done
adb pull "/sdcard/Android/data/$app/files/widget-test" widget-pictures || true
if [ "$failed" -gt 0 ]; then
  # Why Android ended the app is in the system's log and nowhere in the test's own words.
  adb logcat -d -b main,system,crash | grep -E "dev\.hermesgots|AndroidRuntime|chromium|TestRunner" | tail -200
fi
echo "$failed of 3 runs failed"
[ "$failed" -eq 0 ]
