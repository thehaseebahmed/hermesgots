# A new device writes the newest code sessions first, and the rest wait on the host

Signing in on a new machine put the app through the account's whole chat history at once. The plugin's
merge answers its store in the store's own order — `_records` reads `SELECT id, at, deleted, value FROM
chats` with no ordering, which is insertion order, so the oldest sessions come first — and the app wrote
every record as it arrived. Code, whose list is every project session the device holds, filled from the
bottom of the account's history up: minutes of the oldest sessions landing before the first recent one,
with nothing to press and nothing to stop it.

**So a merge writes its records newest first.** The pull is ordered by each record's own activity
(`activityOf` in `lib/sync-window.ts`: `updatedAt`, the day the row began behind it, the record's change
clock last), and the rows are written in that order, so the list the reader opens fills from the top.

**And a code session older than a month is not written onto the device at all** until the reader asks
for it. That is the window (`SESSION_WINDOW_MS`, thirty days), and what it holds stays on the host: the
merge's answer is read, and the records it would only draw far below the fold are left where they are.
A session the reader pinned is never held — a pin is the row kept to hand, and one that arrived a minute
after everything else would read as a lost pin — and a plain chat, a room's marks and a deletion are not
held either: the window is for code sessions, and a deletion is the one record that must land whatever
its clock says.

**The press is Code's, and sync's own state says when to offer it.** A merge counts what it held per
bot, and that count is `SyncState.heldChats`; Code draws `Load older sessions` under its band while any
bot it lists holds something, and the press (`loadOlderChats`) opens the window for those bots and
merges them again, so the rows arrive newest first like any other. The window is a launch's, not a
device's: what the press brought in is in the store from then on, so a device that has asked never asks
again, and a device that already holds its history is offered nothing at all.

## Considered options

- **A page size — the newest hundred — with more on a press.** A count stops for no reason the reader
  can see, and has to grow with the account; ADR 0143 made the same argument for the share sheet.
- **A window on what Code draws, rather than on what sync writes.** The device would still spend its
  first minutes writing thousands of rows it never draws, and every live query over the conversations
  would run with them in it. The list is only the visible half of the cost.
- **Holding every record older than the month, chats included.** A bot's chat list is the screen the
  reader lands on, and its history is what a chat list is for; the ask this answers is Code's.
- **Asking the plugin for a windowed merge (`since`, or a limit).** The merge is a whole-document
  exchange by design — this device posts its records and takes back what the host keeps — and a windowed
  read would need a second way to learn what it had not been told. Left for the day the envelope itself
  is the problem.
- **Holding a pinned session too.** The pin is a reader's decision about one row; a rule that overrode
  it would hide the rows they chose to keep.

## Consequences

- The request a new device makes is the same size as before: the host still answers its whole list. What
  changed is how much this device writes, and in which order.
- A held session is not on the device, so every other reader of a bot's sessions sees fewer of them
  until the press: Code's own pane, a project's page, the project's usage figures, and a link straight
  into a session. Only Code offers the press, so an old session reached by one of those other doors
  waits for a visit to Code.
- Code on a device whose month is empty draws one line saying so and the press under it, rather than the
  list's "No sessions yet.", which would read as though the account were gone.
- The press writes every held session in one pass, newest first, so the rows arrive in the order the
  reader would have wanted them anyway.
- A session worked in this morning is never held, whatever year it began: the window reads the row's last
  activity, not `createdAt`.
- The window measures the host's record clock against this device's own: a phone whose clock is far out
  holds sessions of today and calls the month empty, or holds nothing. Left as it stands — a device that
  far out has worse wrong with it than a list — and worth a net if one is ever seen.
- The window is this launch's. A restart shuts it again, so a device that never pressed is offered
  the press once more, for the same sessions.
