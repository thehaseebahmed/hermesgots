---
status: accepted
---

# A project's tab reads the pull requests a closed session holds

A session's pull-request state lives on the device, read from the plugin a session at a time and kept
on the session's own row. The Code list does not ask per session: it sends one batch, and that batch
names a closed session **unread** on purpose. A closed session's branch is done moving as far as the
list is concerned, so the list leaves the row exactly as this device holds it and the host spends no
GitHub call on a session nothing watches. The plugin's merge sweep then resolves a session the moment
it sees one of its pull requests merge — but it looks only at the sessions the chat list still holds
open (`plugin/merges.py`). Once a session is closed, a merge that lands afterwards is therefore never
seen by any read the list makes, and the project's Pull requests tab would draw that pull request as
Open forever, or as open until someone happened to open the session's own screen.

**The tab reads the sessions the closed list leaves alone.** A project's Pull requests tab asks
after the closed sessions that still hold a live pull request — resolved or discarded, with a pull
request in a state that has not finished — and asks each on the per-session route that answers a
closed session where the batch deliberately does not. The rows are the same freshness clock the list
reads on, newest stale first, capped at a tick's worth (`PRS_TICK_MAX`) and cooled per bot after a
host fails, so a tab of a hundred closed rows is not a hundred GitHub chains every thirty seconds. An
answer with no pull request leaves the row as the device already holds it: an empty answer is not the
news that the pull requests closed, and the held row is the only record of them.

**What this costs, plainly.** The app now has a fourth way to read a pull request: the batch the Code
list makes, the per-session read a chat or a session's own screen makes, the batch's one-at-a-time
fallback for a plugin that predates it, and this held read for a project's closed rows. Four paths
that must agree about what a closed session is and what an empty answer means is a real cost. The
read is bounded and navigates the same in-flight map as the others, joining a read already out for a
row rather than paying its chain twice, and the tab resolves each tick's sessions and their bots once
before handing them to the reader.

**The batch stays as it is.** Its refusal to answer a closed session is what keeps the list's read
bounded and its rows intact: answering them would make every Code tick chain GitHub for sessions
nothing watches, and an older host that knows no record for a closed session would answer none, which
the device would read as "no pull requests" over the ones it holds. The per-session route already
exists for the one reader that has a reason to ask a closed session — its own screen — and this tab
is that same reason, held to a tick. Moving the batch instead would buy nothing the tab needs and
cost every list the work it deliberately avoids.

## Considered options

- **Let the batch answer a closed session too.** Rejected: it would chain GitHub for every closed row
  on every list tick, and the batch's other answer for a session it can't read is an empty list, which
  would erase the held pull requests the device is the last record of.
- **Let the plugin's merge sweep keep watching closed sessions.** Rejected: the sweep's job is to
  resolve a session its merge finished, and it reads the chat list for sessions still open. Watching
  closed rows would revive GitHub calls for work nothing waits on, forever, and a discarded session
  may keep no record to read at all. The app may ask once, from the screen that shows the answer;
  the host should not ask on a timer for a row nobody is looking at.
- **Read every closed session on the tab each tick.** Rejected: a project with a year of sessions
  would chain every one of them every thirty seconds, which is the cost the cap and the stalest-first
  order exist to avoid.
- **Draw no pull request for a closed session at all.** Rejected: the merge is real and the tab's job
  is to show it; dropping the row would hide the thing this read exists to find.
- **Keep the closed session's pull-request stamp in its last activity.** Rejected: a merge found
  after the fact is a read's moment, not news, and counting it would lift a months-old row to the top
  of the Sessions list and mark it unread (amends ADR 0046).

## Consequences

- **A fourth pull-request read path**, with its own rule for which rows it asks and what an empty
  answer means, beside the batch, the per-session read and the older plugin's fallback.
- **The project's tab asks only rows that can be wrong**: closed sessions still holding a live pull
  request, a tick's worth at a time, the stalest first, and a bot that just failed is left alone for
  a moment.
- **A held read keeps what the device holds on an empty answer**, since a closed session's own route
  may answer `{prs: []}` where the batch would have named it unread.
- **A closed session's pull-request stamps no longer carry its last activity** (`lastActivityAt` in
  `src/lib/session-work.ts`): a merge found on a closed row cannot reorder the Sessions list or mark
  it as news.
- **The tab's own read stores the merge**, so the row moves out of Open and into Done without the
  session being opened first.
