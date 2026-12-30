# A session with a green pull request reads Ready

**Amends [ADR 0202](0202-a-session-list-is-drawn-in-status-sections.md)'s section vocabulary, and the
membership [ADR 0046](0046-the-code-list-is-arranged-by-status-and-a-dot-marks-what-this-device-hasnt-read.md)
and [ADR 0053](0053-a-run-in-flight-is-the-code-lists-primary-claim.md) gave Waiting for input.** The
order of the sections, their counts, the folded Closed of a project's tab, the unread dot and the
derived last activity all stand.

**Waiting for input** meant *your move*. It held every live pull request a session had: one whose
checks were running, one whose checks had failed, a draft, and one that was finished, green and
waiting for its review and merge. Only the first three of those are anybody's move. The fourth — the
case the list exists to make findable, a session that has finished and left a pull request for the
reader to merge — read exactly like a session asking a question, so the reader opened a finished one
to find out which it was.

**The decision: a pull request a session has finished with gets its own word, Ready, and Waiting for
input keeps only the reader's own moves.**

- **Waiting for input** holds a session that waits on an answer or an approval — a question, a plan,
  a stall — or one whose **open, non-draft** pull request has **failed** checks.
- **Ready** holds a session nothing of its own runs for whose **open** pull request has **settled
  green**, or has no checks to run at all.
- **Running** is unchanged: a session something runs for is there whatever its pull requests say
  (ADR 0053's primary claim, and the reason a check that fails while the agent works does not move
  the row).
- **Idle** holds every other open session, and that now includes the two cases the old rule counted
  as a wait: a **draft** pull request — the bot's own unfinished work, which is nobody's move but the
  bot's — and one whose **checks are still running**, which asks nothing of the reader and is not
  green yet.
- **The row's mark agrees with its section.** Yellow is the reader's move: a question, an approval,
  or an open pull request with red checks. Green is Ready's open pull request, which a run beside one
  also wears. Everything else at rest is grey, a draft and checks in flight included.
- **A row keeps its pull request's arrow** whichever of Ready and Idle it lands in, so a session that
  left a draft or a run of checks behind is still read as one from its glyph, grey rather than
  coloured.

The four sections became five, in the order **Pinned, Waiting for input, Ready, Running, Idle**, and
a project's Sessions tab keeps **Closed** at the foot.

## Considered options

- **"Checks running" stays a wait.** Rejected: the request this record answers names three moves and
  no more, and a check in flight is the watcher's, not the reader's. What it costs is the yellow the
  row wore; the arrow stays, so a list read by glyph still finds it.
- **A draft with red checks waits.** Rejected: a draft is opened by the bot and marked ready when the
  bot is done, so its checks are the bot's work to read, not the reader's. The row says so by staying
  grey.
- **An open pull request with no checks counts as Idle.** Rejected: GitHub reports none for a
  repository with no CI, and nothing there is red or running, so the pull request is exactly the thing
  Ready names. The row already painted it green under ADR 0046.
- **Ready as a fourth rung of `sessionState`.** Rejected: that ladder reads the session's own facts
  and never a pull request, and folding pull requests into it is what made the checks a wait claim
  rather than a claim about the row's own state. `sessionGroup` is where a pull request has always
  been put beside it.
- **A second rule in the screens.** Rejected: a section composed in `code.tsx` beside a colour
  composed in `session-row.tsx` is how a row and the heading over it come to disagree — the class of
  bug this record exists to end.

## Consequences

- **A reader who used Waiting for input as a merge queue loses it there** and finds it under Ready.
  Every session with a green pull request moves on the day this ships, without another movement in
  it.
- **A session with a draft pull request, or with checks running, turns from yellow to grey.** Its
  arrow and the pull request itself are unchanged; a list read by colour alone reads the arrow now.
- **Three suites and the flow restate the section vocabulary** — `test-session-work.mjs` as a table of
  every fact a claim is read from, `test-code-groups.mjs` for the fold, and `pnpm e2e code-list`,
  which now seeds a session per section so the headings prove the ladder.
- **The sidebar's Waiting for input is untouched.** It lists the host's own reasons a session waits
  (`useWaitingSessions`), which never included a pull request, so the two lists keep answering two
  questions.
- **A thread's pill is untouched.** A thread has no pull request of its own, so Ready is a session's
  word alone.
