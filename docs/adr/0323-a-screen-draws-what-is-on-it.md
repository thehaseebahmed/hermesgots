# A screen draws what is on it

With 1,500 chats on the device and a CPU four times slower than a desktop's, Lineup took 3.6 s to
open Threads and 4 s to start, Spotlight took up to 1.6 s for any switch of place, and a chat of 60
turns stood on its skeleton for up to 5 s. The owner's rule for the app is now: 400 ms is the aim,
anything that can pass it shows a skeleton, and no screen takes more than a second.

The time went on work nobody saw, so that is what went. Nothing looks different.

- **A list draws the rows near the screen.** `NearRows` (`components/near-rows.tsx`) draws a long
  list in runs of twelve, those within a screen and a half, and stands an exactly as tall blank in
  for the rest, so the scrollbar and a place far down the list are what they were. It needs each
  row's height ahead of time, so it is for rows whose height follows from what they hold. We did
  not take a windowing library: they own the scroller, and ours is the page's, shared with its
  header and dock.
- **A chat opens on its newest twelve rows** and draws the older ones above them once the page has
  landed. A chat the device holds a copy of joins the host's newest page to it rather than reading
  every page again; one that has moved on by more than a page opens on that page. A row edited in
  place far back in a chat is therefore seen at the next whole read, as it already was for an open
  chat. The log stays up when a side thread opens in its place, and that thread starts on its own
  newest twelve.
- **A switch of place draws nothing on its way.** It goes by the hub's root so Back has it to return
  to, and drew that chat whole each time. `useHubNavigation` now says `passing` for a draw it will
  move on from before it is painted, and the hub draws no page and asks no host for it.
- **The bots and chats are read once.** Every place kept a live query of its own over the same two
  tables. `lib/shared-records.ts` keeps one of each, hands a new screen its rows in its first draw,
  and keeps a record the same object until it changes. It starts reading before the first draw.
  A hub can then draw in the router's own first commit, before the router listens, so its first move
  waits for the next one.
- **Lineup's screen is asked for as the app starts**, beside the chat's, on a device whose layout is
  Lineup and which has more than one bot on: it is that device's first screen, and waiting for it to
  be drawn before fetching it put one wait after another. Every other screen still loads when opened.
- **A streamed word draws the log.** The hub reads `ChatDriver.page`, which stands still while a
  reply only gains words.
- **Every place that waits on a host shows loading rows.** Projects, Routines, Research, Meetings
  and Lineup's Rooms were a title over a blank page until the host answered.

Tests hold what was done, not how long it took: a time in CI says more about the machine than the
app. They count what is drawn (`test-place-switch`, `test-stream-draws`, `test-near-rows`) and check
that a slow host leaves loading rows (`test-slow-host`). `pnpm bench:perf` is where time is measured.

Starting the app on a device with 1,500 chats still measures a little over a second on that slowed
CPU. What is left is mostly running the app's one main script file, 2.4 MB, which is the hub split's to
cut.
