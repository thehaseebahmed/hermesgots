# A code session is archived, not discarded

Amends [ADR 0080](0080-a-close-is-the-hosts-work-and-the-row-closes-before-it-ends.md)'s words where
it says *Discard*, and brings a code session under the archive [ADR 0159](0159-a-chats-archive-is-hermeses-archive.md)
already gave a chat.

A code session's end was `Discard`: a `discardedAt` stamp of its own, a label no other conversation
used, and a close behind it that removed the worktrees, closed the pull requests and deleted the
branches. A chat's was `Archive`: Hermes's own `sessions.archived` flag, written on the host, read
back by every list, undoable from the Dashboard, and — unlike a discard — reversible. So the app had
two words for one act, and the one a reader is likelier to want back was the one they could not undo
from the app at all.

**The decision: a code session's `Discard` is `Archive`, it is the same mark a chat has, and it can be
unarchived.**

## What each half does

- **The press.** The session's `…` offers `Archive` where `Discard` stood, asks the same question, and
  then does what the discard did: closes the session's work on the host (ADR 0080) and puts the row
  away. It also writes Hermes's archive for the session's chat record, through the route ADR 0159
  built — `POST chats/{id}/archived` — so an archived session leaves `hermes sessions list`,
  `/resume` and the Desktop's list as an archived chat does. A plugin from before `session_archive`
  leaves the device's own mark, exactly as it does for a chat.
- **The mark.** `Conversation.archived`, the field a chat and a run already carry. `discardedAt`
  stops being written; a row that still holds one — written by a build before this — reads as
  archived everywhere, so no device has to migrate before it behaves.
- **The way back.** An archived session's `…` offers `Unarchive` in place of `Resolve` and `Archive`.
  It clears `archived` on the row and on the host, and drops a legacy `discardedAt` in the same
  write, since a row clearing only half of its archive would read as archived again on the next list.
  There is no confirmation: an unarchive takes nothing away.
- **The work is not restored.** The close that ran at the archive removed the worktrees, closed the
  pull requests and deleted the branches, so an unarchived session comes back to the project's open
  list, and its next turn makes fresh worktrees the way a new session's first turn does. The close's
  own rule still keeps a tree with uncommitted or unpushed work and reports it, so nothing written
  is lost by the archive itself.
- **The host reads an archive as closed.** `chats.closed` — what merges skip, what mints no reply
  link, and what AFK settles a claim by — now counts `archived` beside `resolvedAt` and the legacy
  `discardedAt`. A session put away is over as far as the host is concerned, however it was put
  away, and an AFK task whose session was archived gives its claim back on the next sweep as it did
  for a discard.

## Considered options

- **Keep `discardedAt` and rename only the words.** Rejected: two marks meaning one thing would keep
  every list, the merge and the AFK sweep reading both, and an unarchive would still not be the same
  write an unarchived chat makes.
- **Archive keeping the branch and the pull request, and re-adding the worktree on unarchive.**
  Rejected for now: it is a better product but a larger one — a host route that detaches a worktree
  while keeping its branch and record, and a reverse that re-adds it — and the user asked for the
  close as it is today, with the row as the thing that comes back.
- **Leaving the worktree on disk and archiving the session only.** Rejected: a coding session holds
  the most disk of anything the app makes, and the reader archives it to be done with it.
- **Refusing the archive write on a record already closed.** Rejected in `chats.set_archived`: the
  archive is a mark a put-away row must be able to clear, and a guard that counted the archive as
  closed would leave the record archived for good the moment the host wrote one. The guard is a
  deletion, which no archive may undo.

## Consequences

- **`sessionState` answers `archived` where it answered `discarded`**, and `closedAs` answers
  `"archived"`. A legacy `discardedAt` reads through the same function, so the two cannot drift.
- **An archived row carries no clock.** The flag is a boolean, as a chat's archive is, so
  `lastActivityAt` reads a put-away session to its last turn or resolve (a legacy discard still
  counts as the moment it was written). A Closed section orders by work, not by when the reader put
  it away.
- **An archived chat is a closed chat on the host**, which it was not before: a merge no longer
  refreshes its pull requests, a push mints it no reply link, and a canvas's build finds no chat
  under its session. That is the same reading a discarded chat already had, now that the two marks
  are one.
- **`discardedAt` stays in `CHAT_FIELDS`.** Nothing writes it, but a device from before this build
  still speaks it, and dropping the field would make two devices disagree about a row neither can
  write.
- **`docs/agents/hermes-api.md`, `app-layout.md`, `sync.md` and `plugin/README.md` say archive** where
  they said discard, and the ADRs that decided the old word — 0012, 0015, 0080, 0202 — keep it as the
  history of that decision.
