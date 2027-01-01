# A bot's Chat opens the chat its row stands for, and a Main is dated at its session's newest activity

**Amended by [ADR 0368](0368-a-bots-main-is-a-gots-chat-of-its-own.md):** Main is a Gots chat of the
bot's own, so its record's own clock dates it and `sessions.bot_chat` is gone.

Two rules that only make sense together: what Lineup's Bots row says, where pressing it goes, and when
its words are read again.

**The row and the tap are one rule.** A bot's Main is its host's Bot Chat (ADR 0160), a Hermes session
the Desktop and the TUI write too. A bot whose Main has never been spoken in keeps its conversation in
its chats, and the row drew the Main's silence as `No messages yet` over a bot holding dozens of chats
with words. The row now stands for the chat the bot's Chat opens (`botChat`): the Main while it has
words of its own, else the newest of the bot's own chats that has words, else the Main, else its newest
chat. `mainChat` reads the same rule, so `/bot/<bot>/chat`, the face that opens it, and the row's press
all land on one conversation, and a row can never describe a chat its press does not open.

The words stay the device's own, and `botChat` is the only place that decides which chat a bot opens.

**A Main's clock is its session's newest activity.** A chat record's `updatedAt` is the clock the app
reads a row's words against (`lineClock`), and the plugin wrote it once, when Main was adopted. A Main
chatted from the app moved, because the app writes its own clock on every turn; a Main chatted from the
Desktop or the TUI did not, so its words stood stale for ever behind an unchanged clock. `carrying_main`
now dates the record it flags at the Bot Chat's `last_activity_at` when that is later, moving the change
clock with it so every device takes the new words, and leaves a record already ahead of the session
alone. The row's age and place in the list follow the same clock, which is the truth of when the bot
last spoke.

## Considered options

- **Keep the row on the Bot Chat and let a bot with a silent Main say `No messages yet`.** Rejected: it
  reads as a bot with no messages, which is what the reader reported, and it is false.
- **Point the row at the newest chat and leave the press on the Main.** Rejected: the row would describe
  a chat its press does not open, and the reader would land on an empty screen.
- **Read a bot's whole chat list to pick the row's words.** Rejected: it costs a read per bot per pass to
  answer something the merged list already holds.
- **Poll each bot's sessions for new rows to notice a Main that moved.** Rejected: the plugin already
  reads the profile's own `state.db` for the list answer, and `last_activity_at` is one column of it.
- **Date Main at the session's start and let the app read the session's clock itself.** Rejected: the
  app would need a second read per bot to learn what the record should have said.

## Consequences

- `sessions.bot_chat` answers `last` beside `id`, `hidden`, `at` and `owner`: the Bot Chat's
  `last_activity_at` in the app's millis, or zero where the store predates the column. The rule for
  which row is Main is unchanged.
- A Main that speaks costs one record write per device, the same as any chat that speaks.
- A bot whose Main has words keeps the row and the Chat it always had; a bot whose Main is silent shows
  its newest chat and lands there.
- Rooms are not a bot's own chat, so a bot active only in rooms still stands on its Main.
- A chat's words are still read from the host's page and kept on the device, so a device that has never
  read a chat draws none until that read lands.
