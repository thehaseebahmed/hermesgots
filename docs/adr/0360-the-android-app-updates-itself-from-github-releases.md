---
status: accepted
---

# The Android app updates itself from GitHub releases

**Amended by [ADR 0367](0367-the-update-channel-picker-is-a-developer-setting.md):** the channel picker shows only while Developer settings is on, the rolling channel is labelled **Dev** in the app while its stored value stays `latest`, and checks follow **Stable** whenever the switch is off.

The Android app is distributed as an APK, not through the Play Store, and until now a new build was
downloaded from GitHub and installed by hand. It now updates itself from the repository's GitHub
releases on the Mac's two channels ([ADR 0311](0311-the-mac-app-updates-itself-from-github-releases.md)),
with the same Settings › This device › Updates row.

- **Two feeds, one name: `android.json`.** Stable is the newest full release's feed at
  `https://github.com/thehaseebahmed/hermesgots/releases/latest/download/android.json`. Latest is
  the same file on the rolling `latest` pre-release at
  `https://github.com/thehaseebahmed/hermesgots/releases/download/latest/android.json`, which every
  merge to `main` rewrites. `app/scripts/android-updates.mjs` writes a feed; `android-release.yml`
  attaches the release's feed after the APK, and `android.yml`'s `latest` job puts its feed on the
  `latest` pre-release last, through `publish-latest.sh`, so a feed never points at an APK that isn't
  there yet.
- **The feed carries the APK's own fingerprint.** `android.json` is
  `{ version, versionCode, url, sha256, pub_date }`, the APK's address on the tag and the sha256 the
  writer computes from the file. The phone downloads the APK, checks the sha256 while streaming, and
  only then offers it.
- **Two channels in the same row.** Settings › This device › Updates, shared with the Mac through
  `src/lib/updates.ts`, picks **Stable** (the newest release) or **Latest** (every merge to `main`).
  The choice is kept on the phone in SharedPreferences `gots-updates` under `channel`, Stable when
  missing.
- **The phone opens a bottom sheet.** Below 1024 px the channel trigger raises a bottom sheet of
  radio rows for **Stable** and **Latest**, matching the other settings pickers; wider screens keep
  the ghost-pill dropdown (ADR 0311, exception E13). The check button stays beside the trigger.
- **The version rule is the Mac's, bounded by Android's versionCode.** The app installs a feed's
  build when its version name differs from the running app's and its versionCode is not lower
  (`UpdateRules.installs`). Android refuses to install a lower versionCode, so a Latest build newer
  than a release treats that older release as not an update, and switching Latest → Stable waits for
  a release whose versionCode is newer than the running latest build. A switch clears any build
  already downloaded for the other channel.
- **Android's package installer verifies the signature; there is no second key.** The APK is signed
  by the same release key as the installed app, and Android refuses a replacement signed by another
  certificate. A build signed with a local debug key therefore cannot install over the CI build.
- **The manager checks, downloads and asks once.** `UpdateManager` starts in `MainActivity`'s
  `onCreate` on a single thread: thirty seconds after launch, every six hours, and at once when the
  channel changes or the check button is pressed. It fetches the channel's feed over HTTPS with
  bounded timeouts and a 64 KB cap, downloads the APK with a 600 MB cap to `filesDir/updates` through
  a `.part` file, verifies its sha256, reuses a matching existing file and deletes older ones, then
  asks **Install** or **Later** in a native dialog titled **Update ready** (`Gots <version> is
  ready.`). The automatic check stops after a ready build, and the dialog returns on the next resume
  or launch while the build waits.
- **Install opens Android's own installer.** A non-system app cannot replace itself silently, so
  **Install** opens `Intent.ACTION_VIEW` with the APK's FileProvider URI and the package-archive MIME
  type; Android's package installer is the confirmation step. On Android 8 and newer, if Gots may
  not install packages yet, Install first opens the phone's **Install unknown apps** setting for
  Gots and keeps the pending build for the dialog on return.
- **Settings can check at once.** The row's check button asks the `Updates` Capacitor plugin's
  `checkForUpdate`; it reports the version now waiting, or says **Up to date** when the phone already
  runs the channel's build.

## What this leaves open

- **A build installed with a local debug key cannot install over the CI build,** and a CI build
  cannot install over it; uninstall or sign with the same key.
- **Switching Latest → Stable waits** for a release whose versionCode is newer than the running
  latest build, since Android will not accept a lower code.
- **Installing depends on the phone allowing installs from Gots.** Android may ask once through the
  **Install unknown apps** screen; until it is allowed, Install keeps the build waiting.
