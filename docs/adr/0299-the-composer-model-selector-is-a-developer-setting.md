---
status: accepted
---

# The composer's model selector is a Developer switch

App-next's composer drew no model pill after the first phone test removed it, while the model
chooser stayed on the bot profile's Models rows. The chat's per-chat model pick returns behind a
Developer switch, off by default: **Settings › Developer › Composer › Model selector** (ADR 0279
owns the Developer page).

- **The switch is this device's own.** `DeviceSettings.composerModelPicker` and
  `composerModelPickerShown` need both the Developer unlock and the switch itself. Off, no chat
  draws the pill, a chat's stored `modelChoice` stays dormant, and every run names no model.
- **On, the pill stands in the composer's controls row beside +, in the thinking chip's place.**
  It opens the existing `ModelChooser` in a `BottomSheet`: a sheet on phones, a centred card on
  wider screens. A pick is stored on the chat (`Conversation.modelChoice` through `driver.choose`)
  and only that chat's runs name it. The bot's own row stores the empty marker
  `{ provider: "", model: "" }` rather than clearing the field, so chat sync carries the choice as
  ADR 0193 records. The bot profile's host model is untouched; its Models rows keep that setting.
- **Thinking moves inside the selector while the switch is on.** The thinking chip is hidden even
  when the host lists no models; the chooser carries a Thinking row naming the level in effect,
  which opens the same `ThinkingLevels` and saves the pick to this device. With the selector off,
  the thinking chip stays beside +.
- **The composer shows no model scores, on the pill or in the chooser.** The pill wears its
  provider's mark at the start, the model name and the chevron, like the thinking chip with no
  score badge. The chooser's own-row score, model-row scores, provider best score and score note
  are hidden in the composer too. The Profile and Research choosers keep their scores.
- **The driver gates the run, not each composer.** `ChatDriver` reads the switch with the thinking
  level at send time and includes `model` and `provider` only while it is on. A first send that
  creates the chat passes the held pick to `createChat`.
- **The pill hides where it cannot act.** A host that has never listed its models draws no pill (a
  kept copy on this device stands while a slow read is out), and the pill stays out of the
  own-words answer composer and while an edge note (offline, the busy choice) stands.
- **Existing pieces are reused.** `ModelPill` and `ModelChooser` are the one model select; the
  shared `useModelMenu` supplies the cached host menu and its refresh. ADR 0193 decided the same
  switch for the old app; app-next is the app now (ADR 0297) and owns its own setting and code.

## Considered options

- **Pick the bot profile's host model from the composer.** Rejected by the user: the old app's pill
  was per chat, and the Profile › Models rows already set the host model.
- **Show the pill always and gate only the run.** Rejected: a visible control that changes nothing is
  worse than no control, and the device that turns the feature off would still see it.
- **Write a second picker for the composer.** Rejected: the bot profile's chooser already draws the
  providers, search, BenchLM score and refresh; a parallel picker would drift where a reader
  compares them.

## Consequences

- A chat whose pick synced from the old app or another device stays dormant while the switch is off
  and sends that model once the switch is on.
- A host that never listed its models draws no pill, so its chats keep the bot's own model.
- Turning the switch off changes no stored chat record, so turning it back on restores every pick.
