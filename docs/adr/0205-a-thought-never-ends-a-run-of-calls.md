# A thought never ends a run of calls

**Amends [ADR 0202](0202-a-replys-thinking-reads-in-its-work-row.md).** Everything 0202 decided about
where a thought reads stands: it reads inside the work row that holds the call it led into, in that
row's list, between the calls it fell between, each led by a brain mark and read whole. What this
record takes back is the split — 0202's claim that "a stretch of thinking anchored to a call ends
that row there".

## Context

0202 made the row's list the place a thought reads, and then broke the row itself at every thought.
Its reasoning was that a thought is the only thing that reads between two calls, so the row had to end
for the next call to be drawn under it. The list already reads between calls; the split was answering
a question the list had answered.

A reply that alternates — three calls, a thought, three calls, a thought, three calls — therefore
drew three rows of work. Each row that held a stretch restated it in its own line, so the same reply
said "thought" two or three times; each row was a tap of its own, with its own sheet; and the rows read
as separate pieces of work, which is what a reader reported: *"whenever a thought happens, it breaks
the tools row"*. Before 0202 every back-to-back call of a reply drew one row, and that is the
behaviour a reader expects back.

## Decision

**A thought never ends a run of calls. The row takes the next call whatever thinking fell between
them, and its list is the only place the order of calls and thinking reads.**

- **The row's list carries the order.** `workTimeline` already builds it: the stretch that opened the
  reply, the call, the stretch that followed it, the call after that, on to the last thing the row
  did. Nothing about that rule changed — only how many rows it is asked to fill.
- **The row says it thought once.** The line is `Ran 3 commands, read 4 files, thought`: the word
  after the calls, however many stretches the row holds, with no count and no time (0202's rule, which
  this record keeps). The line groups calls by kind — `Ran 6 commands` — so it was never the place the
  *order* of thinking and calling could read; the list is.
- **The row keeps the key it was opened with.** A row keyed by whatever opened it is not remounted when
  a later call or stretch lands in it, so a sheet the reader has open stays open. With no split, the
  key simply never changes for a run of work.
- **What still stands apart.** A card is not a row of work: a call drawn as a question or a delegation
  still draws its stretch as a row of thinking behind the card, and a row that holds only thinking still
  never takes the next call. Text, a steer, a media gallery or an approval still separates two runs of
  calls, because they separate the reply itself.

## What was rejected

- **Keeping the split for readability.** It was 0202's claim that a thought splits a row so a reader
  can see which call each stretch led into. The list shows that exactly, one tap away, and the cost was
  the row the reader was already looking at.
- **Naming each stretch's place in the row's line** — `Ran 3 commands, thought, ran 4 commands`. The
  line groups its calls by kind, so this would need a second ordering rule in the line and would cut a
  wide row with `(+N)` far sooner. The list is where the order is read.
- **Drawing every call as its own row** so nothing is ever split. That undoes the grouping a run of
  calls earns, which 0202 already refused for the same reason.

## What it costs

One row's list can be long for a reply that alternates many times. It is one tap and a scroll, and the
row's line carries `(+N)` for the phrases that do not fit, so a reader still sees at a glance how much
the reply ran. What the row can no longer say in words is where in that run the thinking fell — the
list says it, and the row's line says the total.

**Amended: the row says what it ran, and nothing of thinking.** The phrase this record kept —
`Ran 3 commands, read 4 files, thought` — is taken back by
[ADR 0206](0206-a-work-row-says-what-it-ran.md), which has the row name the calls alone and puts the
working-out behind Appearance's **Show thoughts** switch. The one row, its list's order, and
everything else here stand.
