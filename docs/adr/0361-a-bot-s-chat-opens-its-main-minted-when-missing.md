# A bot's Chat opens its Main, and a host with none mints one

**Amended by [ADR 0368](0368-a-bots-main-is-a-gots-chat-of-its-own.md):** Main is a Gots chat of the
bot's own, minted by the plugin into its store, never the host's Bot Chat.

A bot's Chat opens the record the plugin flags `main` for the bot: the profile's own Bot Chat, which the
Desktop and the TUI write too (ADR 0160). It opens that Main whatever state the Main is in — empty,
silent, or older than a thread. No other chat stands in for it.

ADR 0346 made the bot's Chat open the newest chat with words when the Main had none. That rule read a
Main's words from the device-local `lastLine`, which only a list pass fills, so a Main with words
could look silent; a call's new chat, with its line read, then won the pick. The bot's Chat opened
the call's transcript instead of the Bot Chat.

When a bot has no Main on the device, the app opens no other chat. It asks the host's list, and the
plugin mints a Main: the gateway's Bot Chat when the host can mint one, else Gots's own Main (ADR
0160). The Gots CLI host keeps the same rule: its chat list always answers with a flagged Main, minting its
own (`withMain`) when none is flagged, and a routine's ref naming no chat lands there too. That Main's
id carries the host's address, because the app keys every bot's chats in one table and two hosts often
have a profile of one name. A Main under v0.1.0-beta's id, which named the profile alone, moves to the
host's own id and keeps its session, so its words stay.

**A first message waits for the Main.** One sent before the device holds a Main asks the host's list and
goes to the Main it names, with the model and thinking level picked meanwhile. Where none comes, the
message stays as not sent, with Try again, and no thread is made. The device keeps it, and moves it into
the Main once one comes. A Gots CLI host that answers a list
with no Main is from before this rule, so the message also says to update it: the one reason drawn
beside "Not sent", which otherwise says no more.

**A bot's row says the bot's newest words.** Lineup's row for a bot opens its Main, so its line used to
be the Main's own `lastLine`; a silent Main then drew `No messages yet` over a bot whose words were in
its threads. The row's line now comes from `botWords`: the Main's own last line when it has one, else
the newest line of the bot's other own chats (rooms, project sessions, canvases and routines left
out). The press still opens the Main.

**A bot with no Main on an away host says so.** Where the host did not answer with a Main, the Chat
shows its empty start and, in the box's place, a card for a chat that cannot go on: an error mark,
*Chat couldn’t be opened because the bot is offline.* and *Try again*, which asks the host once more. There is no
composer while there is no chat to send into, since the app does not make one. The Chat opens the Main
on its own when the host answers again: the screen watches the host's reach and asks the list once
more.

## Considered options

- **Keep the wordless-Main fallback and change how the app reads words.** Tried first: a Main with
  activity counts as having words by its clocks. Rejected: a silent Main still opened a thread in
  place of a Bot Chat the official apps always open.
- **Have the app write a Main record itself when none arrived.** Rejected: the plugin is Main's only
  writer, and a client-invented record can collide with a Main the host mints.
- **Keep the bot row's line the Main's own.** Rejected: a silent Main read as a bot with no messages
  over threads full of its words.
- **Show a skeleton while the host is away.** Rejected: the skeleton said the chat was loading when
  there was no chat to open, and gave the reader no way to ask again.
- **Start a thread when the host names no Main.** Rejected: each visit's first message started another
  thread, and none of them was the bot's Chat.

## Consequences

- `botChat` returns the flagged Main or nothing; the newest-chat fallback is gone. `botWords` gives a
  bot row's line: the Main's own last line, else the newest line of the bot's other own chats.
- A bot with no Main on an away host shows its empty start, the card and no composer; it opens the
  Main when its host answers, or after *Try again*.
- A routine answer for a bot with nothing flagged goes to the host's minted Main, not to its newest
  plain chat.
- The dev mock mirrors the host: its chat list mints a Main when none is flagged (unless
  `MOCK_NO_MAIN=1`), `POST /__mock/chats { profile }` seeds one profile's list, and
  `POST /__mock/away { on, profile? }` drops that host's answers so the no-Main card and the recovery
  can be seen in the app.
