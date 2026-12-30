# A thought a sheet holds alone reads whole

**Amends [ADR 0217](0217-a-thought-reads-to-a-cap-and-opens-on-a-tap.md)** where it capped every
thought, and keeps [ADR 0206](0206-a-work-row-says-what-it-ran.md)'s switch over everything here.

## Context

0217 capped a thought at 176px and opened the rest of it on a tap. The reason was the calls: a sheet is
opened to see what the turn ran, and a reasoning model's essay above the first call pushes the calls it
is meant to explain below the fold.

A row that holds only thinking has no call to protect. Its sheet holds the working-out and nothing
else — a reply that only thought, or the stretch behind a question's or a delegation's card — so the
cap hides words there is nothing in front of. The reader opens that row to read the thinking, and the
app answers with a shadow saying there is more, a tap to read it, and a tap to put it back: two taps to
read the one thing the sheet exists for, over a list that ends where the thought does.

## Decision

**In a sheet that holds no call, a thought reads whole: no cap, no shadow, no tap.**

- **The rule is the row's own fact.** `workTimeline`'s sheet is handed the calls it grouped; a sheet
  whose call count is zero hands each thought `whole`. The thought does not count its neighbours to
  decide, and nothing new travels through a pure rule.
- **A whole thought is no target at all.** No `role="button"`, no tab stop, no `aria-expanded`, no
  label naming a state it cannot be in — the same rule 0217 set for a thought that fits under the cap.
- **It measures nothing and observes nothing.** Nothing is clipped, so there is no sign to show and no
  box to watch: a sheet of only thinking costs no layout read at all.
- **The row is still a row, and its sheet is still the sheet.** One line saying what the row holds —
  `Thinking` while the words arrive, `Thought for 12s` or `Thought it through` once they have — opening
  the list the thought reads in. Where a thought reads does not move (ADR 0202).
- **Appearance's switch still governs it.** Off, a row that would hold only thinking is not drawn and
  the status line says the turn is thinking (ADR 0206).

## What was rejected

- **Deciding by how many thoughts the sheet holds** — a sheet with one thought reads it whole. A row
  that groups no call can hold two stretches, and neither of them has a call under it to protect, so
  the rule would leave the second one capped for a reason it does not share.
- **Drawing the thought in the thread instead of the sheet.** It was the first reading of the request,
  and it moves where thinking reads, which 0202 settled and this record does not reopen.
- **Removing the cap everywhere.** A sheet that holds calls still needs it, and that is what 0217
  decided the cap for.
- **Keeping the cap but starting the thought open.** The shadow, the tap and the state all remain, and
  the reader who scrolled past a call to reach it has the same two taps.

## Consequences

- A long working-out can fill its sheet from edge to edge, and the reader scrolls it. That is what the
  row is for, and it is the cost of the cap's absence.
- A sheet of thinking alone stops paying for the measure and the `ResizeObserver` that a capped thought
  needs.
- Nothing else about a thought changes: the brain mark, the rail, its markdown, and the line's span.
