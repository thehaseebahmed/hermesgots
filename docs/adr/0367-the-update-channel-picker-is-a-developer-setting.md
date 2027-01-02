---
status: accepted
---

# The update channel picker is a Developer setting

Settings › This device › Updates already let a Mac or Android device pick **Stable** or the rolling
channel ([ADR 0311](0311-the-mac-app-updates-itself-from-github-releases.md), [ADR 0360](0360-the-android-app-updates-itself-from-github-releases.md)).
That choice is a developer's tool, not something a regular reader needs, so the channel picker now
draws only while **Developer settings** is on (the same five-tap unlock as every other developer
surface, ADR 0279), the rolling channel is labelled **Dev** rather than **Latest**, and **Dev is a
flag rather than a standing choice**: hidden, the updater follows Stable.

- **Off is the default and defaults the active channel to Stable.** With Developer settings off —
  or before the device's settings row has answered — `UpdateChannelRow` draws no trigger, no bottom
  sheet and no dropdown menu. The Updates row still draws its subtitle and check button. With
  Developer settings on, the picker returns exactly where it was: a ghost-pill trigger at the row's
  end, a bottom sheet of radio rows on a phone and a dropdown on wider screens (exception E13).
- **Hidden means Stable everywhere, without erasing the stored choice.** `UpdateChannel.active` /
  the native `active_channel` answer Stable unless Developer settings is on, even when a Dev channel
  is still stored. Automatic checks, the Updates row's check button and every update path read that
  active channel. The stored channel is never rewritten, so a Dev pick lies dormant while the flag
  is off and is followed again — with a check at once if the active channel moves — when Developer
  settings is turned back on.
- **The flag is mirrored to the native updaters.** `useUpdatesMirror` (`use-updates-mirror.ts`) runs
  in both hubs, reads `developerShown` live and calls `setUpdateDeveloper`. Android's `Updates` plugin
  (`setDeveloper`) keeps `developer` in the `gots-updates` SharedPreferences and `UpdateManager`
  reads it through `UpdateChannel.active`; the Mac shell's `set_update_developer` writes the
  `update-developer` file beside `update-channel` and `update.rs` uses `active_channel` at boot and
  in its commands. Turning the flag on or off changes the active channel — clearing the other
  channel's downloaded build on Android — and wakes a check at once.
- **Dev is a label, not a stored value.** `UpdateChannel` stays `"stable" | "latest"` and the native
  stores, feeds and workflows keep `latest`; the app's `CHANNELS` table titles the `"latest"` entry
  **Dev**. Nothing in the updater or its feeds is renamed.
- **The row's subtitle says what it does.** Both apps now read **Check & install app updates**
  instead of "Which builds this phone installs" / "Which builds this Mac installs", fitting on one
  line at the phone's width with the picker hidden.

## What this leaves open

- **A stored Dev choice returns in full when Developer settings turns back on**, so a developer who
  picked Dev and then hides Developer settings starts following Dev again when they reveal it.
- **The flag reaches the shell and plugin through the page.** If the app is killed between changing
  Developer settings and the mirror's write landing, the native updater keeps its previous flag until
  the next page open mirrors it. A native file or preference that was never written reads as off, so
  Stable is the default.
