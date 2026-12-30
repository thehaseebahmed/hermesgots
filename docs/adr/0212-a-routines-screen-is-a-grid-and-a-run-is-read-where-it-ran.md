# The routines screen is a grid of cards, and a run is read where it was run

> Superseded by [ADR 0242](0242-routines-are-a-list-and-a-page.md): routines are a list and a page.

ADR [0200](0200-routines-is-one-screen-for-every-bot.md) gave the screen one section per bot, a
heading carrying the bot's name, its count and a mark saying whether any of its routines were failing
or paused, and a column of cards under it. Reading it at eight bots showed what that shape costs: a
folded screen was eight lines of text over an empty page, a bot's four routines took the whole
viewport one under another, and the mark on a heading asked a reader to trust a word about a set they
could not see.

## Decision

**A heading names its bot and counts its routines, and says nothing else.** The chevron that folds it
stands at the row's end, where the row's other controls are. The state a heading used to carry is on
the cards, where it belongs to a routine and not to a bot: three healthy routines beside one failing
one is not a fact about the bot worth a word that crowds out the two a reader needs.

**A bot's routines are a grid.** One column on a phone and two from 1024px. Three and four columns
were tried at 1280 and 1536px and read worse: at four a card's own name truncated, and more columns
bought a shorter page at the cost of the thing the page is for. A reader with four bots and four
routines each sees four cards at a tape measure rather than sixteen screens of scroll.

**A bar is its run, and pressing it opens the run's summary inside the card.** It was the run's screen
before: one press to a transcript for a reader who often only wanted to know how a routine had been
doing. The summary says how the run ended, when it ran, how long it took and the host's error where it
kept one, and the panel's own icon is the one way to the transcript. The bar says it is open with
`aria-expanded`, and a second press puts it away.

**The agenda's rows are words, not dots.** The dot beside a run said its state in a colour alone —
unreadable to a reader who cannot tell the greens apart, and drawn in the muted tone often enough
that it read as furniture. A row now says whose routine it is and the state that time is in, in that
state's own ink: **Scheduled** for a time still ahead, and for a time that has come the **day's last run's**
ending from the ledger — the row is the day, drawn at the first time it runs — or **Not recorded**
where the host names no run of it. The time's gutter is 56px —
the room "12:33 AM" needs on one line — and right-aligned, so the column of times ends where the
rows begin.

**The drawing is this device's.** A reader who works on the agenda comes back to the agenda, the way a
folded bot stays folded; the record is `routine-view.ts`, one value on this device, and the day the
agenda shows stays the screen's own.

## Considered options

- **Keep the heading's mark and name the failing routine.** The heading would carry a word per broken
  routine, and a bot with three would have three words where its name should be.
- **Cards as a flex column with a width cap.** A cap makes one column of wide cards; the request is
  more routines in the same height, which only columns give.
- **Three or four columns on a wide screen.** A shorter page, and every card's name and history
  bars squeezed to a texture.
- **A sheet over the screen for a run's summary.** It hides the list the reader is reading, and the
  bars it summarizes are inside one card: the panel belongs where the bars are.
- **Two rows per agenda entry with the time above the title.** It doubles the height of a day to save
  8px of gutter.
- **A colour on the agenda's dot and a word beside it.** Both say the same thing twice, and the dot is
  what the request names as unreadable.

## Consequences

- A bot's heading no longer says whether anything under it is broken; the sidebar's Routines dot
  (ADR [0201](0201-the-routines-dot-reports-what-is-failing-now.md)) is what tells a reader that
  something, somewhere, is failing, and the Failing pill narrows to it.
- The summary panel is the first thing on this screen that expands inside a card; the card's height
  changes with the press, and a grid row grows with its tallest card. Its one control is a button wearing
  the external-link icon, at the summary's trailing edge on its centre line, so the panel's text never
  has to share its leading edge with an icon.
- The agenda's rows are taller than a dot row was, and a day holds fewer of them on a phone.
- The remembered drawing is one more piece of this device's state, so two devices can open the screen
  on different drawings, and neither is wrong.
