# A session list is drawn in status sections

**Amends [ADR 0165](0165-code-is-drawn-as-a-bots-chats-are.md) and
[ADR 0190](0190-code-ranks-by-last-activity-and-holds-no-sort-control.md) where they say Code's list
is one flat band.** ADR [0046](0046-the-code-list-is-arranged-by-status-and-a-dot-marks-what-this-device-hasnt-read.md)
and ADR [0103](0103-a-pinned-session-stands-above-the-four-groups.md) decided the sections the first
time; this record brings them back with the words, and the membership, the app uses now.

ADR 0165 made Code's list a bot's chat list — one flat band, a row's state said by its icon, its tone
and its dot — and ADR 0190 ranked that band by last activity. The cost it recorded has since been
paid in every session: **Waiting for You** was the one place to look for what needed the reader, and a
flat band ordered by the reader's clock files a session waiting on an answer beside one that has not
moved in a week. A chat list can afford that: a chat that waits is still a chat you had. A session
that waits is work stopped.

**The decision: both session lists are folded into sections again, in a fixed order, with the words
the rest of the app already says.**

- **Code's list** draws, in this order, **Pinned**, **Waiting for input**, **Running** and **Idle** —
  and only under the All, AFK and project pills. Each header carries its count, an empty section is
  left out, and the heading stays with the scroll. The rows inside a section keep the list's one
  order, last activity newest first (ADR 0190), so the sections decide placement and never ranking.
- **A project's Sessions tab** draws the same four and then **Closed**, holding resolved, archived
  and discarded sessions, folded until the reader asks — the only section that starts folded.
- **Waiting for input** is the sidebar's own phrase for what needs the reader
  (`conversation-list.tsx`), and **Running** is the word the rows, the tool calls and the routine
  screen say instead of *Working*; one state reads as one word wherever it is drawn.
- **A typed search runs flat.** Filtering is still the list with its headers removed (ADR 0046): a
  search is a narrowing of what is on screen, not a pill, and reading a result inside a titled
  section is slower than reading the result.
- **The Discarded pill is gone.** A discarded or archived session is kept by no pill at all, and its
  project's Sessions tab — where Closed holds it — is the one way back to it. The Resolved pill stays
  as the flat list of finished work it already is, and Code draws no Resolved section: a resolved
  session is looked up on purpose, never passed while reading the open list.

## Considered options

- **Grouping only in Code's list.** A project's Sessions tab draws the same rows from the same
  composition (`useSessionRows`), so one list folded and one flat would be two answers to one
  question, and the project tab is where a discarded session is now reached from.
- **A new `session-sections.ts`.** `item-groups.ts` already holds `ListGroup`, the fixed-order fold
  with the empty groups dropped, and the `folded` flag, and it held this exact rule before ADR 0165
  removed it. A second module would restate all four for two callers.
- **Keeping the four old labels** (*Waiting for You*, *Working*, *Closed* in Code). Two words for one
  state — the sidebar's and the list's — is what let the sections drift out of the vocabulary in the
  first place.
- **Grouping under the Resolved pill too.** A resolved session's state can only be Closed, so every
  row would land in one folded section behind a heading that says what the pill already says.
- **A Discarded pill beside a Closed section, as before.** Two ways to the same rows, and the pill
  was the only place a discarded session could be found without its project — which is exactly what
  the reader asked to stop.

## Consequences

- **A waiting session's place is fixed again, and its row keeps its own claim.** A pinned session is
  lifted out of its section into the band above (ADR 0103), so pinning a waiting session moves it out
  of **Waiting for input** without changing what its row says.
- **Archived sessions leave Code entirely.** They were meant to be kept by no pill — out of every
  band, count and search — but no rule said so, so an archived session could be drawn under All. It
  now cannot, and `keeps` is where that is decided, with a unit test.
- **A project tab's Closed takes a row whatever its live claim says.** `sessionState` answers with the
  run in flight first, and it never sees the archive mark, so a session archived while it sits idle —
  or resolved while a run of it somehow still shows — would have been drawn under Idle or Running.
  `sessionSections` takes a `closed` predicate beside the state, and the Sessions tab passes the
  record's own closure (`closedSession`) or its archive, so Closed is where a put-away row lands.
- **The e2e flows that name a section were stale already.** `approval`, `code-requests`,
  `foreign-run`, `afk-stalled`, `live-poll` and `plan-mode` look a section up by name and the flat
  band drew none, so the names they asked for had no region to answer them. They now name **Waiting
  for input** and **Running**, and `code-list` proves the order, the empty section left out, the
  search running flat and the closed section's fold.
- **The audit's rows for those flows name the words the app says**, and `docs/agents/app-layout.md`'s line for
  `code.tsx` says sections rather than a band.
