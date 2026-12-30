# A bot's browser is drawn as a browser

The browser screen drove a page nobody could read. Its pump pinned the page to a phone's
390×844, so every site served its narrow layout to the *bot* — the agent browsed what a phone
would have browsed — and the screen then shrank that phone onto a phone, in a frame small enough
that a line of body text was a smudge. Around it the screen was laid out as a remote control: a
title bar saying *Browser*, an address row of its own beneath it, and a foot holding **Back**,
**Reload**, a line saying who was driving, a **Take over** button, and a field labelled *Type into
the page* with Send and Enter beside it. Five controls for the four things a browser does, and none
of them where a reader looks for them.

**The decision: the screen is drawn as the browser it drives, in four parts.**

**The page is the card's width, and the reader zooms it.** The pump pins the viewport to **1280×720** —
16:9 and 720p, the smallest standard desktop window — through `Emulation.setDeviceMetricsOverride`
rather than through `--window-size`, because a headless Chromium clamps its window to 500px wide and
hands back 200px less height than it was asked for. The frame is then drawn at **the card's width**,
never past the page's own 1280, with its aspect locked: every size of screen shows the whole page, and
a phone shows it small, which is what zoom is for. Zoom runs from fit (1) to four times fit, and the
card pans over the page while it is drawn in — a pinch, the modifier's wheel, or the `…` menu's zoom
rows; the point under the fingers stays under them, since the picture's width is the only thing the
level changes. A percentage pill rides beside the FAB for three seconds after each
change — the same height as it, since it is the same foot — and presses back to fit, so the reader
never has to find the menu to get out and never has to look at it either. At fit a straight drag down still scrolls the *page*
itself: the whole page is on screen and the drag is meant for its content. The frame's cadence drops
from four a second to 2.5 and its JPEG quality rises to 60: the page is 3.4× the pixels a phone's frame
had, and holding four would have tripled what a phone pays for the screen. The page is a **window** and
not a wall: it sits in a rounded card inset from the bar and the screen's edges, with a border and a
soft shadow, so a white page reads as a page rather than as the app's own surface.

**The bar is a browser's.** `ChatHeader` grew a `middle` slot for a bar whose middle is a control
rather than a name, and the browser passes back | the address with its refresh inside it, at the
field's end | the `…` menu. The title the bar would draw is the page's, and it is kept for a screen
reader alone: a browser's bar carries an address, not a headline. [ADR 0222](0222-a-browser-screen-carries-an-address.md)'s
address is the same field, moved up from its own row; the menu holds the **Back a page** that the
foot's Back used to be, and **Type into the page**, which is the field the foot used to hold.

**A wide bar is still a browser's.** The screen's bar spans the window instead of the reading column
(`ChatHeader`'s `wide`): back sits at the left corner and the `…` menu at the right, wherever the
window is wide enough to have corners, and the address keeps the reading column's 672px in the middle.
A browser's own controls are looked for at the edges of the screen, not at the edges of a column.

**The holder is a FAB.** The foot's status line and **Take over** button became one `ControlFab` on
the frame's foot: a mark — the bot or a hand — and the one press that hands the browser to the other
side. The mark alone, since the level rides in the same corner while the reader is zooming: one pill
of one size rather than two of different ones, and the toast that follows the press is what says who
drives in words. The screen's one accent is therefore where the thumb already is, and the frame keeps the
whole screen above it. A toast says which way the switch went, since the button that says it is under
the thumb that pressed it; the FAB carries `data-toast-above`, so the words rise over it rather than
over the button.

**A tap is answered with the field it landed in.** A phone drawing a picture has no keyboard to give
a page, so the pump asks the page what `document.activeElement` is after the tap has been taken —
`Runtime.evaluate` sent on the same CDP socket runs *before* the renderer has drained its input
queue, so the question is put behind a settling timer — and answers `{label, multiline}` or nothing.
The screen opens a dialog named after the field, sends what was typed as the text the page's own
field receives, and can send the Return a form waits for. A tap that landed in a link or a button
opens nothing: a dialog after every tap would stand between the reader and the page.

**A tab closes from the list.** The profile's Browser tab lists the sessions Hermes opened a browser
for, and each row is a tab: it now carries a close, which asks `POST browser/sessions/close` for that
session. The pump ties the page target each session opens to its row (`attach`, from the
`Target.targetCreated` it already handles), so the host closes that page with `Target.closeTarget`
and forgets the row; a row whose page the browser had already let go is forgotten too, and the answer
says which happened. The row goes from the list as the answer lands, and a toast says so — *Tab
closed*, or *That tab had already gone*. A plugin from before the route advertises no `browser_close`,
so an app on one draws no close rather than a control that can only fail.

Three things make that hold at the edges. A browser whose **last** tab closes opens a fresh blank one:
a browser with no page draws nothing and takes no tap, and a reader closing the only row would
otherwise be left with a dead pane. A browser's tabs are forgotten when it stops, so a tab id from the
process before can never report a page closed. And a turn that finds a page open reuses it, so its row
takes the page the browser is drawing (`asked`) rather than waiting for a target that is never
created — without which every row for a reused tab would answer *already gone* and leave the page up.

**The page waits while the bot drives.** A tap, a scroll, a word or a key on the page is the reader's
only while the reader holds the browser: with the bot driving, the screen sends none of them and says
*Take the browser over to use the page* instead. A tap that reached the bot's page mid-turn would move
a page the bot is reading and take it somewhere its own work did not ask for, and the takeover is the
one press that already means *the bot's tools stand down*. The bar's own controls are not the page's —
an address, a refresh, a step back and the menu are the reader's whatever the bot is doing — so the
gate is on the four page inputs alone (`pageInput` in `routes/browser.tsx`). The host still takes any
input it is given: the takeover is what keeps the bot's tools out, and this is the app's thumb, not a
second permission on the route.

## Considered options

- **Keep the phone's viewport and scale it up.** Rejected: the bot would keep browsing a phone's
  layout while the reader looked at a desktop's, and the two are not the same page.
- **Fit the page to the phone's width.** Rejected: fitting 1280px into 390 is the shrinking this
  change exists to undo, and the reader could neither read nor tap what it drew.
- **Keep an address row under the bar.** Rejected: a browser puts its address in its bar, and the
  row cost the frame a strip of the screen on the device that has least of it.
- **Open the typing dialog on every tap.** Rejected: most taps are links and buttons, and a dialog
  over every one would make the page unusable; the menu keeps a way in for a page whose text the
  screen cannot see.
- **Send the focus question in the tap's own command batch.** Rejected by measurement: on a page
  just loaded, the answer was the document *before* the tap in one run of six.

## Consequences

- The agent now browses the desktop layout of a site, which is what was asked for and is a change to
  what its own browser tools see.
- The frame costs roughly twice the bytes a second that a phone's page did.
- `ControlFab` (`components/control-fab.tsx`) is the app's one control that stands over a page, and
  the component-ux table carries it; a second screen that needs one uses it rather than drawing one.
- The foot's field and its Send and Enter buttons retire. What replaces them is the dialog and the
  menu's **Type into the page**.
- A session row is a tab that can be closed, so `browser-sessions.json` carries the page target each
  row opened and a row can disappear; the profile's Browser tab is the list of tabs, not a history.
- The mock's page is a 1280×720 still with a form in its lower half, so `browser.mjs` can prove the
  bar, the sideways scroll, the dialog and the FAB against the one host CI runs.
- The plugin's tests' page names itself in its title as it loads: a tap sent between the first frame
  and the document being ready is dropped by the browser, so those cases wait for the name rather
  than for the frame.
