---
status: accepted
---

# The update channel picker is a Developer setting

Settings › This device › Updates already let a Mac or Android device pick **Stable** or the rolling
channel ([ADR 0311](0311-the-mac-app-updates-itself-from-github-releases.md), [ADR 0360](0360-the-android-app-updates-itself-from-github-releases.md)).
That choice is a developer's tool, not something a regular reader needs, so the channel picker now
draws only while **Developer settings** is on (the same five-tap unlock as every other developer
surface, ADR 0279), and the rolling channel is labelled **Dev** rather than **Latest**.

- **Off is the default and hides only the picker.** With Developer settings off — or before the
  device's settings row has answered — `UpdateChannelRow` draws no trigger, no bottom sheet and no
  dropdown menu. The Updates row still draws its subtitle and check button. With Developer settings
  on, the picker returns exactly where it was: a ghost-pill trigger at the row's end, a bottom sheet
  of radio rows on a phone and a dropdown on wider screens (exception E13).
- **Dev is a label, not a stored value.** `UpdateChannel` stays `"stable" | "latest"` and the native
  stores, feeds and workflows keep `latest`; the app's `CHANNELS` table titles the `"latest"` entry
  **Dev**. Nothing in the updater or its feeds is renamed.
- **The switch is a view, never a rewrite.** The row does not write the channel when Developer
  settings is off, so a channel already stored on the device stays as it was and is shown again when
  the switch turns on. This also leaves the native updaters' own checks exactly as ADR 0311 and ADR
  0360 describe them.
- **The row's subtitle says what it does and fits one line.** Both apps now read **New phone app** or
  **New Mac app** instead of "Which builds this phone installs" / "Which builds this Mac installs", so
  it stays on one line at the phone's width even beside the Developer picker.

## What this leaves open

- **A device that stored Dev before Developer settings was turned off keeps updating from Dev.**
  The picker is hidden, but the native updater still reads its stored channel, so turning Developer
  settings on and picking Stable is how a reader leaves it.
- **The check button checks the stored channel, not a forced Stable channel.** Since the switch does
  not rewrite the stored channel, a Dev device with Developer settings off still checks Dev.
