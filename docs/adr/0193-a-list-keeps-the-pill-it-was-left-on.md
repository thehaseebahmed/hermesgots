# A list keeps the pill it was left on

**Amends [ADR 0145](0145-a-bots-list-searches-in-its-bar.md),
whose "the one pressed is remembered on this device" was one list's rule, and the record that drew
Code's pills.**

The Chat list remembered the pill a reader pressed; Code's list reset to All on every open. A device
that keeps a pill for one list and forgets it for its neighbour is a difference nobody chose, and with
Projects gaining its own two pills it would have been three lists with two habits.

**So every list that draws pills keeps the one it was left on, in this device's `chatFilters` map,
and a device that never pressed one opens on the list's first pill.**

The key is the list's own. The app's lists are keyed by their address — `/chat`, `/code`,
`/projects` — which no bot's id can be, since an id never holds a `/`. A bot's Side Chat List is
keyed by the bot it belongs to, because the list is that bot's: the same bot has one, its address
names the bot, and a reader who put that bot's chats under Unread meant this bot rather than every
bot's chats. The kept value is read against the pills the screen actually holds: one this list does
not offer reads as its first pill, so a value kept by another list, or by an older build, can never
land a reader on a pill their screen cannot draw. A control that narrows to *something* rather than
by a fixed word — Code's project chips — is not a pill for this rule: it narrows what is drawn and
writes nothing, so the list opens on the last named pill.

## Considered options

- **A validator per list** (`isChatFilter`, and an `isCodeFilter` beside it). Two functions to keep in
  step with two pill sets, where the pills the screen already holds answer the same question.
- **Remembering Code's project chip.** The project can be archived or deleted, and a list reopening
  narrowed to a project nobody remembers choosing reads as an empty list for no visible reason.
- **Leaving Code out.** Then two of three lists remember a pill and the third does not, which is the
  drift this record exists to close.

## Consequences

- `useChatFilter`'s guard stops being a chat-list validator and becomes "is this one of the pills I
  draw"; `isChatFilter` retires with its one caller.
- `Settings.chatFilters` holds the pills of every list that keeps one, so its value widens from
  `ChatFilter` to the named pills the app's lists draw. The map stays this device's: it is not in
  `APPEARANCE_FIELDS` and never travels to another device.
- Pills kept under a key this build no longer reads are not migrated: one costs a single unused
  string, and one an older build kept under a bot's id is read by that bot's own list — a chat pill is
  a pill it draws, so the older choice can land there, and one it does not draw reads as its first.
