# The sidebar's waiting row wears the row mark

**Amends [ADR 0192](0192-a-chat-row-gives-the-disc-to-its-icon.md),** where it counts the rows the
app draws out of one shell. That record gave Code's rows, a routine's run and a chat the same 40px
disc — the disc says what the row *is doing*, the bot's face says whose it is — and left one row
behind: the sidebar's `Waiting for input` row drew a bare 20px glyph.

**The row it left out was also drawn wrong.** The row is a flex row that centres its parts, and the
glyph carried `self-start`, which overrode that centring: on a 56px row with two lines of text the
glyph hung 10px above the row's centre, against the row's padding top. A reader scanning the section
saw the mark in the first line's band rather than on the row.

**The decision: the waiting row draws the app's row mark.** `RowMark` — the disc, the corner face and
the news dot, extracted from `ItemRow` so one component draws them — with the warning tone and the
glyph of the reason the row is waiting on: a question, an approval, a plan, a stalled run. The disc
is what `rowTone` gives the same session in Code, so a session that waits reads the same on both
screens. The row keeps the sidebar's own shell — 56px, its 12px of padding, its rounded corners
(ADR 0153) — and the title takes the `font-medium` every other row's title wears.

**`ItemRow` itself is not reused.** It carries a screen list's geometry: a negative margin wide
enough to overhang the list, a 64px minimum height, a 16px title, a press that steps onto an item
beside it. The sidebar must not inherit any of that, and wrapping it in overrides would be more code
than sharing the mark. The boundary between the two choices is the mark.

**The extras stay with Code.** No last-activity time, no pin, no bot's face on the corner: this row is
a way into a session that needs the reader, not a session's own row, and its second line already
carries the host's reason. On the icon rail the row is a 44px glyph like every other rail row, since
the rail has no room for a disc.

## Considered options

- **`ItemRow` in the sidebar, with overrides for its margin, height and type.** One component, but
  the sidebar's rows would then be two shells pretending to be one, and every screen-row change would
  have to be re-checked against the sidebar.
- **A disc drawn inline in the waiting row.** It looks right today and drifts the moment the app's
  row mark changes its size, tone or corner; the two would be the same mark with two authors.
- **Only dropping `self-start`.** It puts the glyph on the row's centre, which is the report's first
  half, and leaves the section reading unlike every list in the app, which is its second.

## Consequences

- `app/scripts/test-sidebar-waiting.tsx` reads the row's `[data-slot="row-mark"]` and the reason's
  glyph inside it, and that the row shows its title and reason alone, with no pin and no face.
- `app/scripts/regression-waiting-row.mjs` measures the row and the mark in a browser and fails when
  the mark is not the row's 40px disc or does not sit on its centre — the one thing a component test
  cannot see, and the flows that draw this row are leaving the sweep.
- The mark is the 40px disc the e2e flows already select (`bot-chats` reads a mark's column), so the
  waiting row joins that contract rather than adding one.
- The waiting section keeps a 56px row on the expanded sidebar: the disc's column is 40px, inside the
  56px the two lines already took.
