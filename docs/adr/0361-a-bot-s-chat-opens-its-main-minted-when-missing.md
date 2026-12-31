# A bot's Chat opens its Main, and a host with none mints one

A bot's Chat opens the record the plugin flags `main` for the bot: the profile's own Bot Chat, which the
Desktop and the TUI write too (ADR 0160). It opens that Main whatever state the Main is in — empty,
silent, or older than a thread. No other chat stands in for it.

ADR 0346 made the bot's Chat open the newest chat with words when the Main had none. That rule read a
Main's words from the device-local `lastLine`, which only a list pass fills, so a Main with words
could look silent; a call's new chat, with its line read, then won the pick. The bot's Chat opened
the call's transcript instead of the Bot Chat.

When a bot has no Main on the device, the app opens no other chat. It asks the host's list, and the
plugin mints a Main: the gateway's Bot Chat when the host can mint one, else Gots's own Main (ADR
0160). A bot with no Main and an away host stays on no chat until the host answers. The Gots CLI
host keeps the same rule for routine answers: a ref naming no chat lands in the flagged Main, and the
host mints its own Main (`ownMain`) when nothing is flagged.

## Considered options

- **Keep the wordless-Main fallback and change how the app reads words.** Tried first: a Main with
  activity counts as having words by its clocks. Rejected: a silent Main still opened a thread in
  place of a Bot Chat the official apps always open.
- **Have the app write a Main record itself when none arrived.** Rejected: the plugin is Main's only
  writer, and a client-invented record can collide with a Main the host mints.

## Consequences

- The Lineup bot row shows `No messages yet` for a bot whose Main is silent, even when the bot has
  threads with words. The row and the Chat press still land on the same chat.
- `botChat` returns the flagged Main or nothing; the newest-chat fallback is gone.
- A routine answer for a bot with nothing flagged goes to the host's minted Main, not to its newest
  plain chat.
