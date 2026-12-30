---
status: accepted
---

# A take the phone heard is the sync server's default profile's

With Local Transcription on, the phone's own model hears the take and no host ever sees it — yet the
row it leaves was filed by whichever bot happened to be nearby. The composer posted it to the bot
whose chat it landed in, so the same log filled up from a different bot each time; the Bubble posted
it to the bot it dictates with, and with the Bot row hidden in that mode (ADR 0276) that bot is the
oldest one that can hear rather than a choice anyone made. A reader opening a take's sheet saw it
belong to a bot they had never dictated with, and History, which reads every bot's log, drew the
take under one bot and the next take under another.

A take a host hears is still the host's: it belongs to the bot that heard it, on that bot's own log,
exactly as ADR 0060 and ADR 0283 say. A take the phone heard belongs to no bot, so it belongs to the
one log every device in the group reads — the sync server's default profile.

- **One rule names the bot.** `app-next/src/lib/dictation-log.ts` is import-free but for the address
  rules: `logHost` answers the host a local take's row is written on, `localTakeLogBot` answers the
  bot there, and `takeLogPlace` / `takeLogProfile` answer the host connection and the id a row is
  written with. Both writers call them — the composer when a take finishes, the Bubble when it
  mirrors its block — so no two call sites carry their own copy of the rule (ADR 0288's own tests are
  `scripts/test-dictation-log.mjs`).
- **The Bubble's coin does not move.** The native service writes the row itself, so the block carries
  the log's bot beside the bot that dictates: `logRoot`, `logKey` and `logProfileId`, filled only
  while Local Transcription is on. `BubbleConfig.Bot.logTarget()` names the bot a row is written to —
  the page's target when it named a whole one, else the block's own bot, which is what a hosted take
  uses — and `BubbleService.land` records through it and hands a kept take over under it. The face the
  mark draws, the name a notice says and the host that hears a hosted take all stay the block's bot.
- **Turning the switch mirrors the block again.** `setBubbleLocalTranscription` re-mirrors after the
  phone takes the flag, so the log target changes with the switch rather than at the next connection
  change.
- **With no sync server linked the device picks one host.** `logHost` answers the host of the oldest
  bot the device holds, ties broken by that address, so two phones holding the same bots agree; that
  host's default-profile row takes the row. A host whose default-profile row the device does not hold
  — a phone linked to a named profile alone — answers nothing, and there the composer keeps the chat's
  bot rather than losing the row.
- **Nothing already written moves.** The rows filed under other bots stay where they are, and History
  goes on reading every bot's log, so those takes keep saying which bot they were said with.

## Considered options

- **Mirroring the sync server's default bot as the Bubble's own bot while Local Transcription is on.**
  Rejected: the coin over other apps would change face and name the moment the switch was turned on,
  which is a change nobody asked for and the user refused.
- **Routing the row on the host by the provider it names.** Rejected: a scoped request serves its own
  profile's plugin store, so a row written while dictating with `/p/zero` cannot reach the default
  profile's store; only the device knows both.
- **Migrating the rows already filed under other bots.** Rejected by the user: they are what they are.
