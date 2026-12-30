# A thought reads to a cap and opens on a tap

**Amended by [ADR 0227](0227-a-thought-a-sheet-holds-alone-reads-whole.md): a sheet that holds no call
draws its thought whole — no cap, no shadow, no tap.** Nothing else here changes.

**Amends [ADR 0202](0202-a-replys-thinking-reads-in-its-work-row.md)** where it settled that a
thought reads whole, and nothing sits behind a control.

## Context

0202 put a reply's working-out in its work row's list, and took the line the earlier list had drawn —
a thought cut at two lines behind "Read it all" — out of it. The reasoning was sound: a reader who
opens the row has already asked for the working-out, and a control inside a list is a second tap and a
line of chrome.

What it did not allow for is the length of the working-out itself. A reasoning model asked to show its
work answers with pages of it, and a list holding one of those stops being a list: the calls the row is
for are below the fold of the thought above them, and a reader who only wanted to see what the turn ran
has to scroll through an essay to find it. The reader asked for the cap back — but not the control: a
shadow at the bottom of a thought says there is more of it, and the thought itself is what says it.

## Decision

**A thought reads to 176px and opens on a tap.**

- **The cap is 176px — seven lines of the thought's own type.** `THOUGHT_CAP` in `src/lib/layout.ts`.
  It is enough of a stretch to judge whether to read on, and it still leaves the calls under it in view
  inside a phone's sheet.
- **The rest of the thought is behind the words, not behind a control.** No button, no count, no
  sentence saying the words are there. A short shadow closes over the last line, drawn in the sheet's
  own colour fading out, so the edge of the box reads as more text rather than as a cut.
- **The whole thought is the target.** A tap anywhere on it opens all of it; a tap again puts it back
  at the cap. A tap that lands on a link in the thinking stays the link's, and so does its Enter: the
  keys are the cap's only while the thought itself is focused. A link reached by keyboard opens the
  thought under it, since a link clipped out of sight is still in the tab order.
- **A thought that fits the cap is no target at all.** Not a tap, not a tab stop, not a shadow, and no
  `aria-expanded`: there is nothing hidden to open, and a control that does nothing is a lie about the
  screen.
- **The box is measured, not assumed.** The words stand in their own element inside the box the cap
  clips, so its height is the whole of the thought at whatever width the sheet is drawn at, and a
  `ResizeObserver` re-reads it when the sheet opens, the phone turns or a face lands. A thought that
  grows past the cap while it streams gains the shadow and the tap the moment it does.
- **Nothing is signalled by colour alone, and nothing is said twice.** The shadow says "there is more"
  to the eye; `role="button"` with `aria-expanded` says the same thing to a screen reader, on a thought
  that has something to open.

## What was rejected

- **The "Read it all" control 0202 removed.** It is a line of chrome in a rail of brain marks, and a
  second tap inside a list the reader has already opened. The shadow buys the same information for no
  words at all.
- **`line-clamp`.** It cuts at a number of lines rather than at a height, cannot be measured against a
  cap the sheet's own width moves, and gives no box to close the shadow on.
- **A count of the hidden words, or an ellipsis.** Both say a number or a mark where the reader only
  needs to know that the thought goes on.
- **Opening the thought on a long press, or on the row's chevron.** The thought is the thing that is
  too tall, so the thought is the thing to tap.

## Consequences

- A thought is read by a tap that was not needed before. A reader scanning a long reply's working-out
  sees the first seven lines of each stretch, and the calls between them, without scrolling.
- The list pays one layout measure when a thought's words change and one when the box they wrap in
  resizes, plus one observer per thought while its sheet is open.
- A thought that fits is unchanged in every way but the wrapper it is drawn in.
