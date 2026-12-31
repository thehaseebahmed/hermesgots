# The browser tab's list is kept true

**Amended 2026-12-31**: the Browser tab is now the Devices tab, and the list is the Visits section under its device cards; the polling rule stands.

The Browser tab of a bot's profile draws the sessions its host opened a browser for. Two things kept
it from answering the question a reader asks it — *what has my bot been browsing?*

**It read once.** The tab fetched `browser/sessions` when it mounted and never again, so a session
the bot started afterwards was invisible: the reader came back to the tab they had left open and
found the list they first saw, saying the bot hadn't browsed yet.

**The row had no page.** The plugin wrote the row at the moment Hermes asked for a browser, calling
`session.state()` the instant after launch — before the pump had read the page, which is a poll a
second behind. So every row carried `url: ""` and `title: ""`, and the tab drew "Untitled page" under
a time. A row that says nothing about which session it was is no answer either.

**The decision: the tab reads its list on a beat and whenever the reader comes back, and the row
takes the page its session lands on.**

The read is `usePoll` at `BROWSER_SESSIONS_MS` (15s) with `onShow`, the app's shared rule for a
screen that keeps something fresh: nothing runs while the page is hidden or offline, and a return to
the app reads at once. Fifteen seconds is the pace of a list that grows once per browsing turn, short
enough that a reader watching the tab sees the session arrive, long enough not to ask a host for a
list nobody is changing.

The row is written in two moments. `browser_gots.create_session` records the ask with the page the
browser is on — where this turn found it — and then names the task on the browser (`Browser.asked`).
The pump already reads the page's address every second to feed the screen's title line; when that
address moves away from the page the turn found, it settles the task's row with the page the turn
went to (`Browser._note`), once, so the row says where the turn took the browser and no later
navigation relabels it. A turn that never moves keeps the page it found, which is true of it; and a
row is never written with the page a *previous* turn left behind, which is the bug this fixes a second
time — the pump reads that page too, and it must not count as this turn's. A browser the phone opened
itself has no task, so it writes no row: the list is Hermes's sessions, not the reader's visits.

## Considered options

- **Poll only while the tab is on screen, with no beat.** Rejected: a reader who stays on the tab
  while a routine browses behind it would still see nothing, which is the same complaint one step
  later.
- **Record the page on every address read.** Rejected: the row would follow every navigation the
  reader makes afterwards, so the list would relabel a past session with wherever the browser is now.
  "The page it landed on" is the fact the row is for.
- **Wait inside `create_session` for the page to arrive.** Rejected: it is the agent's turn on the
  other side of that call, and a list is never worth making it wait a second for a nicer label.
- **Have the app read the browser's current page for the newest row.** Rejected: the row is per
  session, the browser has one page, and after the turn they are not the same fact.

## Consequences

- `BROWSER_SESSIONS_MS` joins the paces in `src/lib/freshness.ts`; the tab's read is a `usePoll`, so
  a hidden page asks nothing and a return to the app asks at once.
- The plugin's row is written by the provider and settled by the pump: `Browser.asked(task, page,
  title)` records the ask with the page the browser was on, `Browser._note(url, title)` settles it
  with the page the turn went to, once. A `create_session` that records but is never driven leaves the
  page the browser found, which is honest — the browser was asked for and nothing moved.
- `scripts/test-browser-tab.tsx` proves the tab draws a session that appears after it mounted, with no
  remount; `BrowserTest.test_the_page_a_session_lands_on_is_what_its_row_says` proves the row over a
  real Chromium, and two `FollowTest` cases prove in one second that a row takes the first page and
  that a browser nobody asked for writes none.
- A host from before this change answers the same shape; an app from before it still draws the URL
  once it is written, since it already read `url`/`title`.
