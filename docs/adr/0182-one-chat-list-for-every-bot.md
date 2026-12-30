# One Chat list for every bot, and today's UX kept as Bot Chat v1

**Amended by
[ADR 0191](0191-the-chat-lists-menu-names-the-state-its-switch-turns-on.md): the bar's three-dot holds one
row, *Hide routine runs*, whose press shuts the menu. And by
[ADR 0192](0192-a-chat-row-gives-the-disc-to-its-icon.md): a chat's disc keeps its icon and its bot stands
on the corner at all times, as Code's rows and a routine's draw them. And by
[ADR 0200](0200-routines-is-one-screen-for-every-bot.md): a bot's routines are one screen for every
enabled bot under the sidebar's Code row, so the Routines row this record put on a bot's Settings page
is gone. And by
[ADR 0205](0205-a-bots-own-chat-has-a-door-over-the-chat-list.md): a Main has a door again — a strip of
every bot over the list's rows, and the chats under it named Threads. And by
[ADR 0211](0211-a-bots-door-opens-only-the-hosts-chat.md): the strip's pills narrow it as they narrow the rows,
a tile is plain at rest rather than a card, and a door that can open the host's chat and nothing else
says so instead of landing this list in silence.**

**Supersedes the layout halves of [ADR 0161](0161-a-bot-opens-on-its-main-and-its-chats-are-one-screen-away.md)
and [ADR 0162](0162-the-developer-switch-stands-for-the-flat-list.md).**

Those two records were both answers to "where does a reader land when they press a bot": 0161 opened a
bot on its Main with its chats one screen away, and 0162 kept the list it replaced behind a Developer
switch. Both assume the sidebar's unit is a bot. The app's reader does not arrive holding a bot — they
arrive holding something they said to one of them and want to find again. A sidebar of bots asks them to
choose a door before they can look for the room.

**The decision: the app has one Chat list, and a bot is a name on its rows rather than a door in the
sidebar.** `/chat` draws every enabled bot's chats and rooms as one flat band — the pins on top in the
order they were made, the rest by when each chat last moved at all — with no day headings. Each row
wears its bot's face where a chat's list used to wear a bubble: the face is the row's identity, and no
row draws the bot's name as text (the face announces it to a screen reader, and the list's search finds
a chat by it). A room keeps its members' faces and appears once however many rosters seat it. A bot's
**Main** is no row of the list: it is the bot's own conversation with its host, reached at the bot's
address, and how to surface it is a question this record leaves open rather than answers badly.

**A state takes the disc, and the face moves to the corner.** A waiting row's alert, a working row's
spinner and a routine run's clock own the 40px disc, as they always have; the face takes the corner
badge a row already had for its bot. A row that most wants the reader must still say what it is doing,
and a row with no state to show spends the disc on who it is.

**Routine runs are rows, behind one switch.** A run row already exists only because the routine
delivered to Gots — Hermes drops `[SILENT]` and never delivers `local` — so every run row is a delivery
meant for the reader. They are shown by default, and the bar's three-dot holds one switch, **Routine
runs**, that hides them from every pill and from the search. The choice is a fact about the account, not
the device: it rides the appearance record, so two devices draw the same list. The pill row stays five —
All, Unread, Archived, Chats, Rooms — because a second control for the same thing is one too many.

**The foot picks a bot before it starts anything.** A merged list has no bot to start a chat of, so New
room asks which bot first, and nothing is minted until one is picked; New chat opens a screen of its
own, where the bot is picked above the composer and the first send makes the chat (ADR 0186). The pin
book is the app's, not a list's: five pins across every bot, refused by the switch and by the write, and
pins already over five are kept rather than quietly undone.

**Two panes, and one blank answer.** At the split width the list keeps the lane and the item lane says
"Pick a chat" until a row is opened — it does not open the top chat as Code does, because the top row
is not what the reader came for. Code is asked first: a project session's address is a chat's too, and
that lane is Code's.

**Bot Chat v1 is today's app, kept whole.** Developer Settings' switch, off by default, draws the Bots
section, a bot's address landing on its Main, and its other chats on the Side Chat List one press away;
`/b/<bot>/sidechats` exists only under it and lands `/chat` otherwise. The flat list is deleted, with
its stored switch: a device that had chosen it lands in the new UX, because the layout it chose is the
one thing this record removes. The switch's key is new (`botChatV1`) rather than the old one reused:
reusing a key whose meaning has moved would hand a device a layout it never chose, and the layout rule
is a named union so that a third layout is a compile error at every reader.

**Settings is the only door to a bot.** No bot page is built here, and no chat header leads to one. A
bot's routines lose the bar they stood in, so its Settings page gains a Routines row: the page keeps a
door without a new screen to design.

**What this costs, said plainly.** The sidebar draws no unread news while Bots is gone — the Chat row
carries no badge, which is the obvious follow-up. Pins made before the change can outnumber five. A
single tail bound over the merged list leaves chats far down it without a line, as chats past the bound
do today. And a Main has no door but its address until a later record surfaces Mains — ADR 0205 gave it
one, ADR 0211 changed what that door does.
