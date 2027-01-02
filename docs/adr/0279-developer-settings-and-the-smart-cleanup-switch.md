---
status: accepted
---

# Developer settings hold the Smart Cleanup switch

App-next had no developer settings: today's app keeps its feature switches behind a developer key
on the device, and the new app had not brought that page across. App-next now has its own: five
quick taps on the app version at the foot of Settings reveal a **Developer** group at the end of
the list, and its page holds feature flags. Its first group is **Dictation**, with a **Smart
Cleanup** switch, off by default.

- **The unlock is local and sticky.** `developer` and `smartCleanup` live on the device's settings
  row (`device-settings.ts`) and never sync. A fresh install and a row that never wrote the fields
  draw no Developer group and no Smart Cleanup; `developer-settings.ts` holds the import-free rules
  (`developerShown`, `smartCleanupShown`, `tapUnlock`: five taps inside 2 s).
- **On = Active; off = Hidden & Disabled.** Off, `smartCleanupShown` is false. Settings › Dictation
  draws no Cleanup row and the Model sheet draws no Cleanup heading, Normal or Smart row; the
  composer's local take skips the phone's Smart step; and the mirrored `smartCleanup` preference on
  the phone (written by the hub's Bubble mirror through `Bubble.setSmartCleanup`) makes
  `LocalModelStore.cleanup` return `normal` for Bubble takes and makes the plugin refuse choosing
  Smart. The stored `localCleanup` choice and the downloaded Smart model stay as they were, so
  turning the switch back on restores the Smart choice and every surface.
- **History is not gated.** A dictation row already cleaned up keeps its `Cleaned up` block, its
  `level` and the Smart level name (`Smart · Fluid Speech Pro`); the switch gates the model's
  selection and runs, never a row the log already holds.
- **Its own switch.** Developer's unlock reads `developer && smartCleanup`, as today's app's
  switches do, and the Smart Cleanup row is what a developer turns on for this feature.

## Considered options

- **Riding the Developer unlock alone.** Rejected: hiding Smart cleanup for now is its own
  decision, and off must be the default on a fresh device.
- **Hiding only the Smart row and leaving Normal in the sheet.** Rejected: Normal alone is no
  choice; the Cleanup row and the sheet's Cleanup section are the selector for it.
- **Clearing `localCleanup` or deleting the Smart model when the switch turns off.** Rejected: the
  switch is a view over the feature; deleting the download and the stored choice would make
  turning it back on start over.

**Superseded on this point by [ADR 0369](0369-dictation-runs-nano-and-muesli-on-llama-cpp.md)**: dictation now ships only Cohere Transcribe 2 Nano and Muesli Cleanup, both on llama.cpp, with no developer switch, engine picker, Dictation test or Peel runtime.
