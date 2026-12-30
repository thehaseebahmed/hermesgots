# A bot's own chat has a door over the Chat list

ADR 0182 put every bot's chats and rooms in one list and left a bot's **Main** out of it, because a
Main is the bot's conversation with its host rather than a chat the reader made. It said so plainly:
"how to surface it is a question this record leaves open rather than answers badly", and "a Main has no
door but its address until a later record surfaces Mains". This is that record.

**The decision: the Chat list stands a strip of every enabled bot over its rows, and each tile is a
door into that bot's Main.** The tile is the app's existing bot card — the picture over the name, the
whole tile one press — so a bot reads the same here as it does in New project's picker; the strip is
the app's existing sideways row. The tiles stand A–Z by the name this device says for each bot (ADR
0149), so two hosts both sealed "Hermes" are told apart here as everywhere else. A tile is a link to
`/b/<bot>`, which is already every other way into a bot, rather than an address of its own: one door,
so a sidebar row, a notification and the strip cannot disagree about where a bot opens.

**Three to a page on a phone, four from the tablet step, and no ring.** A tile is its page's share of the
column less its share of the gaps between them — two gaps at three, three at four — so the tiles and
their gaps are the column exactly and nothing peeks in at either edge: a bot is whole or it is not there.
The gap is four pixels rather than the strip's usual eight, so a page reads as faces with air between them
rather than as spaced cards. The row snaps, so a swipe lands on the next page rather than between two
tiles, and a device with more bots scrolls. The tile is drawn large — its face two-thirds of its width,
a little over its own box so the art's transparent margin becomes the air between two bots rather than a
band around each, and six pixels under it the name, over up to two lines and cut with an ellipsis past the
second — and wears no ring: a face and its name are the whole of what it is, and an outline around one
read as a card the reader might not have pressed.

**The chats under it are named.** The rows wear one heading, **Threads**, drawn by the same group the
Side Chat List uses for "Side Chats". Without it the strip and the rows read as one band of two kinds
of thing.

**A tile says news for its Main alone.** It wears the app's unread dot (ADR 0188) when that bot's Main
is past its read point, and says so in the name a screen reader hears. Not for the bot's other chats:
those stand right underneath as rows with dots of their own, and a count of them over the list would
say the same news twice. The Mains ride the walk the rows already make (`useBotRows`), so the strip
costs the app's front screen no query of its own.

**A door asks for the Main when there is none.** Where this device holds no Main for the bot, the door
reads that bot's chat list from its plugin once — that read is what makes the plugin mint a Main, since
the plugin is Main's only writer (ADR 0182's plugin-first rule, unchanged) — and opens the Main it
answers. A host that answers with none lands the list, which is where such a bot landed before. A bot
the last chat-list pass could not reach is not asked at all: it is away, not Mainless, and a door that
stands blank for the merge's bound is worse than the list it would land.

## What this costs, said plainly

- The app's front screen now has three bands — the bar, the strip, the threads. On a device with many
  bots the strip is long and scrolls sideways within the list's column.
- A tile is a door and not a row: it draws no age, no line and no state, because what it opens is one
  conversation and not a list of them.
- A bot with no Main whose host is away still lands the list, and the strip's tile for it leads to a
  round trip instead of a screen. It is no worse than the address was, and no better.

## Alternatives considered

- **A Main as a row of the list.** Rejected: it re-enters the flat band ADR 0182 settled, and a row
  promises a title, a line, an age and a state a bot's permanent conversation has none of.
- **A Bots section in the sidebar.** Rejected: ADR 0182 removed exactly that, because the reader
  arrives holding something they said and not a bot to choose.
- **A peer screen of bots, one press from Chat.** Rejected: a second list of the same bots to keep in
  step with the rows, for a set that is usually one to three long.

## Amended by ADR 0211

The strip, its order, its pages, its one dot for Main's news and its door into `/b/<bot>` stand as this
record made them. Three things are no longer what they were, and
[ADR 0211](0211-a-bots-door-opens-only-the-hosts-chat.md) is the record for each: the pills narrow the strip as
they narrow the rows, a tile is plain at rest with its muted background on hover and focus rather than
a card, and a door that can open no chat opens nothing and says so rather than landing the list in
silence.
