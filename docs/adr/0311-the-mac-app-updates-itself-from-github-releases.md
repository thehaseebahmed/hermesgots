---
status: accepted
---

# The Mac app updates itself from GitHub releases

**Amended by [ADR 0367](0367-the-update-channel-picker-is-a-developer-setting.md):** the channel picker shows only while Developer settings is on, the rolling channel is labelled **Dev** in the app while its stored value stays `latest`, and checks follow **Stable** whenever the switch is off.

**Amended by [ADR 0359](0359-a-release-is-named-after-the-app-version.md):** a release is named after the app's version and always builds the Mac app, so no release carries an earlier one's feed forward.

**Amended by [ADR 0360](0360-the-android-app-updates-itself-from-github-releases.md):** the Android app shares the two channels and the Settings › Updates row, reading its own `android.json` feeds.

The Mac app (ADR 0308) is not in the App Store, and until now a new build was a dmg downloaded from a
workflow run by hand. It now updates itself with Tauri's updater plugin, reading a feed on the
repository's own GitHub releases.

- **The feed is `latest.json` on the newest release**, at
  `https://github.com/thehaseebahmed/hermesgots/releases/latest/download/latest.json`. A release that moved
  `app-next/**` builds the Mac app (`macos-release.yml`, dispatched by `release.yml` beside the APK)
  and attaches the dmg, the update bundle, its signature and the feed. A release that didn't move the
  app copies the previous release's feed forward, since `latest/download` only ever looks at the
  newest release.
- **Updates are signed with the updater's own key**, a minisign pair from `tauri signer generate`.
  The plugin refuses a bundle whose signature doesn't match the public key built into the app, and
  that check can't be turned off. It needs no Apple account: the key is the repository's, kept as the
  `TAURI_SIGNING_PRIVATE_KEY` secret, with the public half as the `TAURI_UPDATER_PUBKEY` variable.
- **The public key is injected at build time, not committed.** `app-next/scripts/mac-updates.mjs
  config` writes the `--config` overlay a workflow passes to `tauri build`. A build without it — a
  local build, or any run before the key exists — has no `plugins.updater`, and the shell skips the
  updater rather than refusing to start (`src-tauri/src/update.rs`).
- **Two channels: Stable and Latest.** Settings › This device › Updates, in the Mac and Android apps, picks one; the Mac
  shell keeps the choice in a file of its own (`update-channel` in the app's config folder; Stable
  when there is none) and Android keeps its own in SharedPreferences (ADR 0360). Latest reads `mac.json` on the rolling
  `latest` pre-release, whose Mac files every merge's run of `macos.yml` replaces, feed last. The
  release is named for what it holds rather than for the Mac, so other platforms' latest builds can
  join it, each with a feed of its own. A pre-release is never
  GitHub's "latest" release, so it doesn't move the Stable feed. Its tag stays where the pre-release
  was first made, which is the one tag in the repository that is not a dated release.
- **The channel drops down from the row on wider screens and opens a bottom sheet on a phone.** The
  Updates row says what it is for and carries a ghost-pill trigger at its end with the two channels:
  below 1024 px it raises a bottom sheet of radio rows, as the settings rules have a list picked
  from do, and a wider screen keeps the dropdown the owner chose for two choices. The settings rules
  (ADR 0055) say a list picked from opens a sheet and a card holds no picker; for two choices the
  owner chose the dropdown instead. It is an exception for this row (E13 in
  `.agents/skills/component-ux/references/deviations.md`), not a new rule for short lists. On a
  phone the bottom sheet takes over (owner, 2026-12-30).
- **A merge's build is a version of its own**, `0.1.0-beta.main.512` (the app's version and the
  run's number), and the shell installs whatever build its channel's feed names when it is not the
  one running, newer or not. Switching from Latest back to Stable then moves to the release,
  and a main build's version needs no order against the next release's.
- **The shell checks, downloads and installs on its own, then asks once.** Thirty seconds after launch,
  every six hours and at once when the channel changes, the channel's build is installed over the bundle on disk while the window stays
  open; a native dialog then offers *Restart* or *Later*, and *Later* is the next launch. Nothing of
  the automatic check is in the page, so the web build and its rules are untouched.
- **Settings can check at once.** A button beside the channel's dropdown asks the shell's
  `check_for_update`, which checks the picked channel there and then, installs what it names and
  asks the same *Restart* or *Later*; it answers *Up to date* when this Mac already runs that build.
  The owner asked for it (2026-12-24) so a new build needn't wait for the next six-hourly check. One
  check runs at a time, the button's or the shell's own, and a second waits its turn rather than
  failing, so two never download over each other and a channel switched mid-check is still checked.
- **The version is `package.json`'s**, which a release that moved the app has already bumped
  (`release.mjs`), so every release that ships a Mac build is newer than the last.

## What this leaves open

- **The app is still not signed with a Developer ID.** The first install still needs a right-click
  Open. An update downloaded by the app itself is not marked as quarantined, which is why it is not
  expected to ask again, but that is untested on a real Mac.
- **macOS ties privacy grants to the code signature.** An ad-hoc signed app changes identity with
  each build, so a grant such as Accessibility or the microphone may be asked for again after an
  update. A Developer ID signature is what fixes that, and `docs/agents/desktop.md` lists its secrets.
- **A bundle the user can't write** (installed by another account into `/Applications`) fails the
  install; the app logs it and keeps running.
