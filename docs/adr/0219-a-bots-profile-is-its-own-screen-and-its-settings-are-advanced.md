# A bot's profile is its own screen, and its settings are Advanced

**Amended by [ADR 0357](0357-a-hosts-connection-edit-clears-caches-and-member.md): the address and
key rows for a bot this device links to no host of its own stand in Advanced settings' Gots section
and open a full-page Connection editor at `profile/connection`, keeping the row id.**

**Amended by [ADR 0229](0229-a-bots-threads-tab-lists-its-coding-sessions.md):** the first tab draws
the bot's coding sessions beside its chats and rooms.

**Amended by [ADR 0221](0221-a-bot-with-no-chat-opens-on-its-chat.md):** the drawer over the chat draws
the profile's bar alone, and the profile's MCP and Skills pages stand inside that drawer rather than
leaving for their `Advanced` addresses.

**Amended by [ADR 0259](0259-a-bots-connection-is-a-row-and-a-warning.md):** *Gots* also carries how
the bot is heard — a `Connection` row under the plugin its host runs — and the profile itself warns
while that answer is a timer rather than a stream.

[ADR 0106](0106-a-bots-page-is-what-the-bot-is-then-its-settings.md) made a bot's page the bot
itself — its switches, its picture, how it connects — under the caption *Bot*, with every settings
page listed under it in one card. Living with it showed what the page had become: a settings menu
that happened to open on the bot, read the same whether the reader wanted its soul, its chats or its
model, and stretched across a laptop the way a settings list is. Nothing about it was the bot.

**The decision: a bot's address is its profile, not the list of settings it used to open, and its Hermes
settings are *Advanced*, one screen of rows behind the profile's menu.**

**The profile is a face, a name, a state, and five tabs.** Its picture, its name and its presence
line stand over one bar of five icon tabs — its threads, what it waits on, the browser it will work
in, what it has coming up, and what it is made of — and each tab is a segment of its own address, the
first being the address itself. The shape is a phone's, so the screen keeps one column at every
width and never spreads into two.

**Its threads are its chats, its waits are the app's own.** The first tab draws the bot's chats and
rooms as every list draws them. The second draws what the app already knows waits on the reader — an
approval or a question, read from the one shared `runs/live` poll — filtered to this bot, so nobody
asks a list twice or words one wait another way.

**Its files are edited from its fifth tab.** The bot's `SOUL.md`, `memories/USER.md` and
`memories/MEMORY.md` are three cards, each opening the file whole in a field that saves through the
bot's own host — the plugin's `profile-files` route, whose table of three ids is the whole of what it
can read or write. A host from before that route draws no card at all rather than an editor whose
Save would fail.

A file a writer is doing two saves of at once is one of the two when they are done, never a blend:
each save writes a sibling of its own and moves it over the file. A file that is a symlink is read
through it, which is the file Hermes itself reads into the session's prompt — and a save replaces
the link with the words, since what the reader typed is what the file is to hold from then on.

**What the bot is, sits under them, in two sections of its own.** *Models* holds the model the bot
thinks with and what it falls back on — the two settings `General` keeps, surfaced where a reader
looks for what the bot is, both opening the app's one model picker, the fallback saying *Not set*
until one is chosen. Its row writes the head of the chain Hermes tries; the whole chain stays on
`General`'s own screen. *Capabilities* holds the servers it works with and the skills it can load. Its
own switch and *Delete bot*, full width at the foot, complete the tab — its picture is the face above
the bar, and pressing it is how the picture changes; muting it is a row of the profile's menu, since
muting is about a bot's noise rather than about what it is.

**Advanced is two sections, in the order a reader answers them.** *Gots* is what this app owns —
the plugin its host runs, and, for a bot this device links to no host of its own, the address and key
it dials — then *Coding* and *Notifications* in a card under them. *Hermes* is what the bot's own server serves: *General*, *LLM Providers*,
*Speech-to-text* and *Delegation*. Each row is still at the segment it has always had, so a typed
address, a kept link and a notification all land where they did, and a caption over a card sits at the
same gutter and gap here as on every other page of the app.

**From 1024px the profile opens as a drawer over the bot's chat.** The chat's bar names the bot, and
the press on that name opens the profile in the app's side drawer with the conversation still behind
it — the profile is about the conversation, and leaving it to read about the bot was a step out and
back. Below 1024px the same press is the address, and the profile is the screen. An address typed at
1024px draws the profile in a lane of its own rather than stretched across the pane.

**The browser tab lists the sessions the bot's browser was opened for** (2026-12-08 amendment,
[ADR 0226](0226-a-bots-browser-is-opened-from-its-profile.md)). It was drawn as a window with the
bot's face and one *Open Browser* door that said *Coming soon* while nothing stood behind it. The
browser is a page of its own — a frame, its controls and its holder need the whole screen — and the
tab is its way in: the sessions the host opened a browser for, newest first, each row opening
`/browser?bot=<this bot>`. The bot rides that address, since a browser is one bot's, and no row of the
sidebar opens one any more.
