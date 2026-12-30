# A rail's peek is the row's content, and one card follows another

The icon rail shows a collapsed sidebar row's card beside it, on a pointer's rest or a held finger
(PR #119). The card drew the whole open row — its mark, its name and its news — in a fixed 256px box,
and any row's card opened at once while another of the rail's was open or had just closed.

Four things were wrong with it, and they were one mistake: **the card was a copy of the sidebar
rather than the part of it the rail cannot draw.**

- **It repeated the mark.** The card stands 12px off the icon it belongs to, and that icon is
  already the row's mark or the bot's picture, so every card said what the reader was pointing at
  twice.
- **It was one width for every row.** A feature's one word and a bot's name over its state line drew
  the same 256px card, so a short name sat in a box three times its size and a long one had room it
  never used.
- **It moved at 100ms an arrival and a departure**, which read as a card that lingered under a
  pointer already gone.
- **Two cards could be drawn at once.** Running down the rail opened the next card from the first
  hop, while the last was still fading out, so a reader turning from row to row saw two boxes and two
  names for a moment. The rule that decided it (`opensAtOnce`) read a group's open count and the
  timestamp of its last close — bookkeeping that had to be right about a duration the browser owns.

**The card draws the row's content and nothing the rail already draws.** A feature's card is its
name and its news dot, a pin's is the canvas's title, a bot's is its name over its state line, a
waiting session's is its title over its reason. `SidebarRowBody` is told the form it is drawn in
(`row`, `icon`, `peek`) rather than whether the sidebar is collapsed, so the three cannot drift.

**Its width is its row's.** The card is `w-max`, and the popover's own `max-w-(--available-width)` is
the only ceiling; a row's own `truncate` cuts a name longer than the room it has, as it does in the
open sidebar.

**One card follows another, timed by one number.** The card arrives and leaves over `PEEK_MOTION_MS`
(75ms, down from 100). A pointer arriving on a row of the rail closes the card another row opened at
once, and this row's card is due after that same duration, so the last card has gone before the next
is drawn. Only a pointer arriving on the rail from outside waits the 350ms dwell. The crossing grace
(150ms) stays as it was, because it exists for a pointer crossing the 12px gap into the card, and a
pointer that has moved to another row is not doing that.
