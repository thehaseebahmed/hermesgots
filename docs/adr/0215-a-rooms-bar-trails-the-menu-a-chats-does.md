# A room's bar trails the menu every conversation's does

**Supersedes in part [ADR 0153](0153-a-bot-s-list-is-the-way-into-every-conversation.md)**, where it
said a room's bar carries no menu and its sheet keeps the marks, and **completes
[ADR 0196](0196-a-conversations-bar-is-one-head-and-one-line.md)**: every conversation's bar is one
head, one line and one `…`.

## Context

0153 put a room's pin, its archive and its disband in the one Edit sheet the app's conversations
share, because a room's bar trailed no `…` — the bar was the title, the members line, and nothing at
its trailing edge. ADR 0196 then gave every other conversation a `…` again: a chat's Pin, Archive and
Delete, a session's Pin, Resolve and Discard over Delete. A room kept the sheet's copy.

A reader who moved between a chat and a room saw the difference at a glance: two bars of the same
shape, the chat's ending in a control and the room's stopping short. The room's marks were one press
deeper than a chat's, in a sheet whose other job is to edit the record, and the sheet had grown a pin
switch of its own — the app's only one — purely because a bar could not read the app's book of pins.

## Decision

**A room's bar trails the `…` a chat's does, and it holds the same three things.** Its `…` offers
`Pin` and `Archive`, which are the reader's own marks, then `Disband`, which is the Host's write and
stands behind its own question; the ending is offered only where the Host advertises `rooms_write`,
so a room whose Host cannot write one draws the two marks and no ending.

**The Edit sheet keeps only the room's name.** Its name is the Host's own write, as before; its marks
and its ending are the bar's, as a chat's are (ADR 0196).

**The sheet's pin switch goes, and the rule only it read.** `pinSwitchOf`, `usePinsInApp` and the two
sentences they said are deleted with it, so no surface counts the app's pins ahead of a press: a
sixth pin is refused by the writer and answered with `PIN_FULL_SUBTITLE` in a toast, exactly as a
press from any chat's `…` already was.

## Consequences

- The menu is one component (`components/chat/chat-menu.tsx`) for a chat and a room, taking the action
  that ends the conversation as an argument, so the two cannot word one press apart.
- A room's screen and a chat's read as the same kind of screen: the same bar, the same trailing
  control, and one press to the same marks.
- The app no longer says, before a press, that its book of pins is full. It says so when a press is
  refused, which is what every chat's `…` did already.
- A room's reply keeps a bubble — a room groups several speakers, so its words need a block of their
  own — drawn on the app's muted wash at the size a chat's reply is drawn. Its bot's picture stands in
  the row's own left column at a chat's 32px, level with the name that opens the bubble; the name is
  the bubble's first line, and the reply's files and words follow it inside that bubble. A room's
  files are one cell size whichever side sent them (240px, 288 from `md`), rather than a chat's share
  of the row: a reply's bubble fits what it holds, and a cell that were a share of it would have no
  width at all — and one thread drawing two sizes of the same photo would read as two kinds of file.
- The lines the app says about the room rather than in it stand centred across the thread, as the note
  about its making does, and the notices that fall together are one block of lines rather than items a
  message's gap apart. The who-is-working line is the exception: it is the app's status line, so it
  stands on the left edge every other screen puts its status on.
