# A back control steps back, or closes the drawer it stands in

The app draws a round way back in most headers, and it draws the phone's drawer over whatever screen
the reader was on. Both had a way back that was neither: an arrow could name a destination the reader
never came from — `to={CANVAS_PATH}`, `to="/settings/developer"`, a `root()` of the profile's tab — so
a screen an address opened cold and a screen a row opened stepped differently, and the press on the
phone and the control on the bar disagreed about where back went. And the browser's own back, on the
web build and inside the app's webview, took the entry the app stood on while the drawer was open:
the drawer stayed drawn over a screen the reader had just left.

**The decision: every back control does one of two things — the step the app's own press makes, or
the close of the sheet or drawer it stands in.** Nothing else. An arrow is `up()`'s move: back to
whatever opened the screen, and, where an address opened it cold and nothing stands behind it, the
screen it names put in that one's place (`lib/nav.ts`). A control whose screen has no step gives its
own: a sheet's close, a drawer's root closing the drawer, a page's way back onto its parent as a step.
`BackButton` keeps no destination at all — its `to` is gone — so the rule cannot drift back one control
at a time.

**The drawer takes an entry in the browser's history for as long as it is open.** A back pop is then
the drawer's to answer: it closes, and the screen the reader was on is still the address behind it. The
entry rides beside the router's state rather than in the address, so the drawer is no screen of its own
and no address a reader can reload onto (ADR 0221 draws the bot's own pages the same way). A press on
the drawer's own way out — the sheet's close, a sweep of the screen behind it, the phone's press — steps
off that entry, so the reader's next back is the screen's and not a press that goes nowhere. A row's
press leaves the entry alone: the row's own move is the one the reader asked for, and on this app's
layout most of the drawer's rows replace the entry anyway (`root()`, ADR 0260).

**The phone's press keeps the order it has** (ADR 0260): a pop-up standing in front takes the first
press, so a drawer that is open closes on it, and the press behind that returns to Home.

## Considered options

- **Letting every arrow call `history.back()` and nothing else.** Rejected: a screen an address opened
  cold — a notification, a reload, a link — has nothing behind it, and the arrow would leave the app
  from under the reader. `up()` already keeps the step where there is one.
- **Drawing the drawer as a route of its own (`/menu`, or a query in the address).** Rejected: it is a
  panel over a screen, not a place; a reader reloading onto it would meet a drawer with no screen under
  it, and every address a row carries would need the panel's segment stripped and put back.
- **Closing the drawer on a `popstate` without taking an entry.** Rejected: the browser's back has
  already left the entry by the time the pop is read, so the drawer would close with the screen behind
  it already gone — the reader would be a screen further back than the press they made.
- **Making the bot's own pages step through history as well.** Rejected: they are states of one screen
  with no addresses (ADR 0221). Their root control closes the drawer, which is the second thing this
  record asks of a back control, and the page steps are the panel's own.

## Consequences

- A header's arrow and the phone's press make the same move on every screen that draws one.
- A web reader with the drawer open presses the browser's back once and the drawer closes; the reader
  stays where they were.
- `BackButton` has no `to`; a screen whose way out is not a step passes `onClick`.
- `src/lib/drawer.ts` holds the drawer and its entry; `app-shell.tsx` draws it from there.
