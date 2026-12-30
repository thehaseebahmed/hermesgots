# A reply's call is said by its row, not by a line

**Amends [ADR 0196](0196-a-conversations-bar-is-one-head-and-one-line.md)** where the bar took "the
words the reply would be saying" when the reply drew no line of its own.

## Context

0196 gave a conversation one line under its title, decided by `threadLineFor` from the thread's own live
row, so the bar and the reply's foot could not word one moment twice. A working reply draws no line of
its own while a call of its runs — its work row already says what it is doing (ADR 0070) — and the bar,
with nothing to repeat, would have fallen to the bot's presence, which reads as idle. So `0196`'s rule
reached past the line and took the reply's *activity* instead: the words `describeActivity` would word
the turn with, the call's own phrase among them.

That fallback drew a live row under the reply's own row. While a call ran, the thread's `LineRow` —
spinner, then the call in words — stood under a work row that was already pulsing for the same call, so
one reply wore two live marks for one fact. And the words the call was given could say nothing at all: a
tool the table doesn't know is `Using a tool…`, which names no work and tells a reader nothing the
pulsing row above it hadn't already said. The reader asked for the marker gone and the row's own
animation kept.

## Decision

**While a call of a reply runs, nothing words it but the call's row.**

- **The thread draws no line while a call runs.** `threadLineFor` hands its screen nothing when the last
  reply has a call in flight, so no `LineRow` stands under a row that is saying the same thing. The
  reply's foot already stood down for this reason (ADR 0070); the thread's own row and the bar now
  follow it.
- **The bar falls through to what the screen says when nothing of the thread is live.** A chat's bar
  reads the bot's presence while its reply runs a call, and the pulsing row under it is the live thing.
  The bar keeps saying the thread when the thread has words: a wait on the reader, a reply that is
  thinking, a reply that is writing.
- **The row says it by pulsing its words, and by nothing else.** ADR 0092's rule, unchanged: no sign
  ahead of a work row's words, and no spinner on one.
- **A call's own words stay where a call's words belong.** `describeActivity` still words a running call
  for the reply's foot, which draws them only where the call has no row of its own on screen.

## What was rejected

- **Keeping the line and dropping only its spinner.** The sentence is the duplicate, not the spinner:
  two marks for one call is the fault, and a second sentence with no loader is still a second line.
- **Keeping "Searching code…" and dropping only "Using a tool…".** A reader cannot tell which call a
  generic phrase belongs to when the row above names it exactly, and the row's words are the ones that
  keep up with the call.
- **Leaving the bar silent for every live moment.** A turn that is thinking or writing has no row
  saying so, and the bar is the one place over the thread that can.

## Consequences

- While a call runs, a chat's bar reads the bot's presence rather than the call. The thread's row is
  the live thing, one row deep.
- `scripts/test-bar-line.mjs` pins the rule over the pure line, and `scripts/test-thinking-line.tsx`
  pins that a reply running a call draws its row and no line at all.
- A reply that is thinking or writing is worded exactly as before, in the bar and in its foot.
