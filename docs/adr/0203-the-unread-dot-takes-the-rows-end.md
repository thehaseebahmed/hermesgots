# The unread dot stands at the row's end, under its time

Supersedes one clause of [ADR 0046](./0046-the-code-list-is-arranged-by-status-and-a-dot-marks-what-this-device-hasnt-read.md)
and of [ADR 0056](./0056-a-code-rows-dot-needs-a-read-mark-before-it-can-show.md): the dot's place. Both
put it "at the icon's top-right". What the dot means, what it reads and when it is written stand
unchanged — the read point of [ADR 0188](./0188-the-read-status-travels-with-the-account.md) and the
mark of 0056 are untouched.

A list row's end held the time, and the dot sat on the disc's corner. On the corner it competed with
what the disc already says: a run's spinner, a wait's alert, a removed repo's lock, a pull request's
arrow. Two claims on one 40px disc, and the smaller one — an 8px dot — read as a speck beside the
glyph rather than as the row's news.

The row's end is now one column of two parts: the time it was last busy, and under it the dot that
says something landed since this device read it. While the dot stands, the time is drawn in the dot's
own blue; once the item is read the dot goes and the time returns to the muted grey. The pair reads as
one mark — a timestamp tinted with the news it carries — rather than a time that vanishes exactly when
the row moved, which is when a reader most wants to know how long ago that was.

The slot under the time is the row's, not the dot's: a row that is pinned stands its pin there, and one that is muted its bell before the pin, because a pin and a mute are facts about the row a reader scans for in the same place. News outranks both — a row with something unread wears the dot alone — since a list whose every mark stood at once would say nothing at a glance.

The swap lives in `ItemRow`, which every list draws its rows with — Projects, Code, Meetings,
Research, a bot's chats, a project's sessions and its pull requests — so one column serves them all,
and `RowMark` stops carrying news at all. The `sr-only` words travel with the dot, and `UnreadNews`
draws the words and the dot as one shape for a list row's end and the sidebar's alike.

## Considered options

- The dot in place of the time, the first cut of this record: rejected on review — the row loses its
  age at the moment it holds news, and a page of dotted rows says nothing about when anything moved.
- The dot beside the time on one line: rejected — the slot grows wide enough at a phone's width to
  squeeze the title, and two marks side by side read as two claims rather than one.
- The dot on the corner and the time as it was: rejected — the corner is where the disc's own state
  stands, and on a row of many bots it is also the bot's face.
- Colour the time in the info blue and draw no dot: rejected as the only mark — a tint alone reads as
  emphasis on the time rather than as unseen news, and the app's marker is a dot (`UnreadDot`).
- The dot at the end with the time moved into the status line under it: rejected — that line already
  carries the session's project, branch, draft or wait's reason, and the time is not what it is for.

## Consequences

- `ItemRow` draws a trailing column: `when` on top, the dot under it while `unread` is set, and the
  time in the info blue until the dot goes. Each part takes the height of the line it stands beside, so
  the dot is centred on the row's second line rather than crowding the time, and the row is as tall as
  its body, so a row with news does not grow where a row without one does not.
- `RowMark` loses its `unread` prop, so no caller can put the dot back on a disc, and the flat span it
  drew (with its `ring-2`) is gone: the dot is `UnreadDot` with its glow, the mark the sidebar's rows
  wear.
- Research's and Meetings' rows never carried the dot: their screens read their lists from a host, and
  nothing handed a row the news. They now hand `ItemRow` the read point they hold, so a mission or a
  meeting past it wears the dot its sidebar row already reported — the four lists that show a time now
  say the same thing in the same place.
- The Code flow's dot case (`scripts/e2e/code-list.mjs`) measures the dot under a time that is still
  drawn, on the time's own right edge and centred on the row's status line, and compares the two colours
  while the dot stands; its pinned case measures the pin in that same slot, and that the line no longer
  carries it.
- `pinnedLine` is gone: a row's line is its own words (`rowLine`), and the pin, the bell and the dot are
  the end's. `ChatMarks` carries `muted`, so a chat's mute rides its row as its pin already did.
- The sidebar's rows are outside this: its four feature rows wear the dot at the row's end already, and
  a bot's row keeps its dot on the picture's corner with the age at the row's end.
