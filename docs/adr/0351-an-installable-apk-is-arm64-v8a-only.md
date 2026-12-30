---
status: accepted
---

# An installable APK is arm64-v8a alone

The Android APK doubled in one commit: `gots_0.1.0-beta_1602dd_android.apk` is 119.9 MB, against
about 48 MB before ADR 0349 shipped Peel Listen 1. That change added
`com.microsoft.onnxruntime:onnxruntime-android:1.22.0`, and the APK packages its native library for
every ABI the AAR carries, uncompressed: 17.4 MB on arm64-v8a, 12.6 MB on armeabi-v7a, 20.5 MB on
x86 and 20.9 MB on x86_64. ONNX Runtime alone is 71.7 MB of the current APK. The other native pieces
add up to the rest: LiteRT 28.6 MB, llama.cpp 7.2 MB, then dex 6.7 MB and web assets 4.1 MB.

Nothing in the build filtered ABIs or split the APK, so one delivery carried all four copies,
including the two x86 ones only an emulator runs. GitHub Actions' `android-latest` artifacts went
from 27.5 MB to 55.2 MB between `83b3e9e0` and `d642e75f`, the same doubling.

## Decision

1. **The app's `defaultConfig` filters to `arm64-v8a`.** Every phone and tablet the app supports
   runs it. This covers the tester build on `latest` and the release build alike, since both come
   from the same Gradle configuration.
2. **`ANDROID_ABIS` picks another ABI list for a build that needs one.** It is comma separated and
   is read from the environment beside the existing `ANDROID_VERSION_*` variables, so the default
   changes no build that does not set it.
3. **The widget-drawing emulator job sets `ANDROID_ABIS: x86_64`.** Its emulator runs x86_64 and
   installs the debug APK, so the override keeps that one job working without putting three extra
   ABIs back into what testers and users download.

## Considered options

- **Remove the Peel/ONNX runtime.** Rejected: it drops a feature ADR 0349 deliberately shipped, and
  the build is back to about 48 MB only by losing it.
- **Per-ABI split APKs.** Rejected for now: it publishes several files per build and changes the
  publish-latest script and the single APK name users download, where one arm64 filter gives the
  same saving for the ABI every device uses.
- **Drop only the x86 and x86_64 ABI copies.** Rejected: it saves about 41 MB and leaves the
  armeabi-v7a copy of every native library in a delivery no 32-bit phone needs, at about 78 MB.
- **Keep all ABIs.** Rejected: the APK is more than twice the size for emulator-only ABIs.

## Consequences

- The APK drops from 119.9 MB to about 47 MB while Peel, LiteRT and llama.cpp all stay.
- A 32-bit-only Android device can no longer install the APK. None is a supported target.
- A developer running the app on an x86_64 emulator sets `ANDROID_ABIS=x86_64` for that build.
