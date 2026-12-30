# A developer switch hides the three list screens

The app draws its work as three **list screens**: **Chat** (`/chat`), every bot's chats and rooms as
one band (ADR 0182); **Projects** (`/projects`), every bot's Hermes Projects; and **Code** (`/code`),
every project session (ADR 0236). Home already draws that work as one tree, and asks a different
question — how a chat, a project and a session stand to one another — but it was never a replacement
for the three lists, which each keep a control of their own.

A reader who does not use one or all of them still meets them everywhere: three rows in the sidebar,
three addresses, a chat's way back, a session's way out, a project's way out, and the list lane each
of the three draws beside what it opened.

**The decision: Developer Settings offers one switch, *Hide Chat, Projects and Code*, on by default,
that takes the three list screens away together.**

**On by default: the app draws the three lists only where a device has turned the switch off.** A
fresh install, and a device whose settings row never wrote the field, is the smaller app. Home's tree
is the way to the same work either way, so a reader who wants a list turns the switch off and gets
all three back. The switch stays local — a phone that wants the smaller app and a laptop that wants
the whole one are two devices' answers, as **Bot Chat v1** is.

**Home is where a hidden screen lands, whatever `/` draws.** Under the new UX that is the tree of
rooms, agents and work (ADR 0236); under **Bot Chat v1** it is the active bot's door, since that
layout has no tree. The rule names one address, and the layout decides what stands at it.

**What the switch takes away.** The three sidebar rows; the three addresses, each of which lands `/`
instead of drawing; and the list lanes the three would stand in beside a chat, a project or a session.

**What it does not take away.** Home's tree and everything it opens. A project's own screen
(`/projects/<bot>/<id>`) and a session's chat (`/c/<id>`) are screens of their own, not list screens,
so they keep their addresses and their rows in Home. A bot's threads and coding tabs are not trimmed
either. The switch removes three lists, not the work they list.

**Nothing is deleted, and nothing stops being read.** The three screens' code stays, their live
queries stay, and the account's sidebar record keeps the three rows' ids and the places the reader
gave them: the gate decides what is drawn, never what the record says, so turning the switch back on
returns every row where it was. It never rides `APPEARANCE_FIELDS` either, so one account's devices
can differ.

**Every way in, back and out asks the same rule.** `/chat`, `/projects` and `/code` are gated on it;
`/b/<bot>/sidechats` and `/browser`'s fallback, which landed the Chat list, land `/`; and so do a
chat's way back, a session's leave and its delete, a project's way out and New chat's **New project**.
The words follow the landing: the chat's control reads **Back to Home** and a session's **Back to
Home** where they used to read **Back to Chat** and **Back to Code**. A notification that names
`/projects` (a clone that failed) lands Home too, through the same gate.

**The rule is one import-free leaf.** `src/lib/list-screens.ts` holds the three addresses,
`hidesListScreens`, `isListScreen` and `landingOf`; `src/lib/chat-layout.ts` re-exports the addresses
so no call site changes and every stored pill key still names one string. The rule imports nothing, so
`scripts/test-list-screens.mjs` reads it with no database and no DOM, as the sidebar's table and the
charm's rule are read; `useListScreensHidden` in `chat-layout.ts` is the same answer kept live from
the settings row.

## Considered options

- **One wrapper around the router that refuses every hidden address, and let each in-app destination
  bounce off it.** Rejected: a bounce draws the hidden screen's redirect for a step and leaves a
  control reading *Back to Code* on a device that draws no Code, and two replaces for one press. The
  leads ask the same rule instead, so the words and the landing agree.
- **Hiding a project's own screen and a session's chat too.** Rejected by the reader: the switch
  removes the three lists, and Home's tree still opens the work under them.
- **Trimming Home's tree of projects and sessions while the switch is on.** Rejected: Home is the
  front door and not one of the three screens, and the switch would then have nowhere to land.
- **A Settings switch rather than a Developer one.** Rejected: it is a developer's own preference
  about which screens exist, beside **Bot Chat v1** and the lab switches, and not a thing a reader is
  asked about in setup.
- **Off by default, so a reader opts in to the smaller app.** Rejected by the feature's owner: the
  smaller app is the app, and the three lists are what a device opts back into. The cost is the one
  recorded above — a fresh install draws no Chat, Projects or Code until someone opens Developer
  Settings and turns the switch off.
- **Deleting the screens' code or stopping their reads.** Rejected as YAGNI in reverse: the switch is
  a gate, and a screen turned back on must draw from what it drew before.
