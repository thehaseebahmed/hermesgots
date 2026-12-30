# The routines dot reports what is failing now, not news that was read

## Context

ADR 0188 made a dot mean one thing: news behind an item's read point. Every feature row in the sidebar
— Chat, Code, Research, Meetings — wears it for items that moved since the reader last looked, and
opening one clears it. That works because a chat has a read point. A routine does not: a job is not
read, it is watched, and the thing worth marking is that it is broken now, not that it ran since the
reader looked.

## Decision

The sidebar's **Routines** row wears the same dot while any routine of any enabled bot is failing.
The mark is a state, not news: opening the screen does not clear it, and it goes only when a read says
nothing is failing any more.

It is learned in two ways. The Routines screen's own reads report what they heard into this device's
record. Between visits, a slow pass asks every enabled bot for its jobs alone — no run ledger — at most
once every ten minutes while the app is open; a bot that did not answer keeps the mark it had, since
silence is not recovery.

## Considered options

- **A read-point dot, like the other four rows.** It would need routine rows to be read one by one,
  and it would answer "did you look?" where the reader's question is "is it broken?".
- **No dot; the section's marks are enough.** The screen is one press and one read away, but nothing
  tells a reader who is not on that screen that a routine broke overnight — the case the dot exists
  for.
- **A fresh poll of every bot each list cycle.** Never stale, and every bot's host pays for it every
  45 seconds on every device.
- **Only what the screen has read.** No background traffic, and no dot until the reader opens the
  screen — which is the moment the dot stops mattering.
- **A push from the plugin's record of a failed run.** Immediate, and it needs a plugin release; the
  pass reads what every screen already reads.

## Consequences

- The dot can be up to ten minutes stale in both directions: a failure that started a minute ago
  waits for the next pass, and a recovery waits for a read to say so.
- A routine failing for a week keeps the row dotted for a week. Every other dot in the app clears when
  the reader looks, so this one will be read as noise by some readers; the screen's sections are
  where the detail is.
- The sidebar gains one jobs read per enabled bot every ten minutes — a background cost the app did
  not have, bounded by the record and by the pass's own guard.
- The dot is this device's knowledge about a host's state. Two devices can disagree about whether
  something is failing, and neither is wrong.
- ADR 0188's sentence that every dot measures a read point now has one stated exception, and this
  record is the one to read with it.
