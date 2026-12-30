/**
 * Where a session stands, as every screen reads it: a chat whose turn has ended is still working
 * while a subagent it dispatched is, which is why the app draws it from the poll it already makes
 * (`runs/live`'s `subagents`) rather than from a read per session — and a question or an approval
 * still comes first, on the thread's pill as in a project session's row. For the Code list the
 * ladder starts one rung higher: a session its own run is running claims Working outright, so no
 * wait mark and no pull request's checks reach Waiting for input while it runs (ADR 0053).
 */
import assert from "node:assert/strict"
import test from "node:test"

import {
  closedSession,
  hasNews,
  lastActivityAt,
  newEnds,
  newWaits,
  readPointOf,
  rowTone,
  runInFlight,
  sessionGroup,
  sessionState,
  threadState,
  workLine,
} from "../src/lib/session-work.ts"
import { pr } from "./fixtures/pr.ts"

const session = (facts = {}) => ({
  resolvedAt: undefined,
  archived: undefined,
  discardedAt: undefined,
  planPending: false,
  ...facts,
})

test("a live subagent with no live turn reads working", () => {
  assert.equal(sessionState(session({ subagents: 1 })), "working")
  assert.equal(sessionState(session({ local: { streaming: false }, subagents: 2 })), "working")
})

test("closed is the two marks, not the state a run can outrank", () => {
  assert.equal(closedSession({}), false)
  assert.equal(closedSession({ resolvedAt: 1 }), true)
  assert.equal(closedSession({ archived: true }), true)
  assert.equal(closedSession({ discardedAt: 1 }), true, "a legacy discard reads as archived")
  assert.equal(closedSession({ resolvedAt: 1, archived: true }), true)
})

test("nothing at work is idle", () => {
  assert.equal(sessionState(session()), "idle")
  assert.equal(sessionState(session({ subagents: 0 })), "idle")
})

test("a turn in flight is still working, with or without subagents", () => {
  assert.equal(sessionState(session({ live: "running" })), "working")
  assert.equal(sessionState(session({ local: { streaming: true } })), "working")
})

test("a question or an approval outranks the subagents working beside it", () => {
  assert.equal(sessionState(session({ live: "waiting_for_approval", subagents: 1 })), "waiting")
  assert.equal(sessionState(session({ local: { waiting: true }, subagents: 1 })), "waiting")
  assert.equal(sessionState(session({ planPending: true, subagents: 1 })), "waiting")
})

test("a resolved or archived session reads as it did, unless something of it still runs", () => {
  assert.equal(sessionState(session({ resolvedAt: 5, subagents: 2 })), "resolved")
  assert.equal(sessionState(session({ archived: true, subagents: 2 })), "archived")
  assert.equal(
    sessionState(session({ discardedAt: 5, subagents: 2 })),
    "archived",
    "a legacy discard reads as archived",
  )
  assert.equal(
    sessionState(session({ resolvedAt: 5, live: "running" })),
    "working",
    "a run in flight outranks the closed marks too: Closed holds sessions nothing runs for",
  )
})

test("a wake owed by finished subagents reads working until the wake run starts", () => {
  // The window the plugin posts the wake run in: no live turn, no subagent still running, but the
  // host owes the session a run. It must never collapse to idle — that is the stall the user sees.
  assert.equal(sessionState(session({ waking: 1 })), "working")
  assert.equal(sessionState(session({ subagents: 0, waking: 1 })), "working")
  assert.equal(threadState({ waking: 1 }), "working")
  assert.deepEqual(sessionGroup(session(), undefined, undefined, 0, 1), {
    state: "working",
    prTick: false,
  })
  assert.equal(
    group(session(), undefined, undefined, 0, 1),
    "working",
    "the Code list's group reads the same fact",
  )
})

test("a wake owed reads behind what wants the user, like the subagents do", () => {
  assert.equal(sessionState(session({ waking: 1, local: { waiting: true } })), "waiting")
  assert.equal(sessionState(session({ waking: 1, live: "waiting_for_approval" })), "waiting")
  assert.equal(threadState({ waking: 1, waiting: true }), "waiting")
})

test("a closed session stays closed while a wake is owed, as one whose subagents still run", () => {
  assert.equal(sessionState(session({ resolvedAt: 5, waking: 1 })), "resolved")
  assert.equal(sessionState(session({ archived: true, waking: 1 })), "archived")
})

test("a wake the host has settled stops the working it owed", () => {
  assert.equal(
    sessionState(session({ waking: 0 })),
    "idle",
    "the wake run is listed; nothing is owed",
  )
})

test("a thread's pill reads working while its subagents run", () => {
  assert.equal(threadState({ subagents: 1 }), "working")
  assert.equal(threadState({ streaming: true }), "working")
  // A run the host lists but this device is not streaming — one started on another device — is a
  // spinner on the thread's card too, so the card never says "nothing here" about a run that runs.
  assert.equal(threadState({ live: "running" }), "working")
  assert.equal(threadState({ live: "waiting_for_approval" }), "waiting")
  assert.equal(threadState({}), "idle")
})

test("a thread waiting on the user keeps waiting over its subagents", () => {
  assert.equal(threadState({ waiting: true, subagents: 2 }), "waiting")
})

test("a failed reply reads failed, unless something still works", () => {
  assert.equal(threadState({ failed: true }), "failed")
  assert.equal(threadState({ failed: true, subagents: 1 }), "working")
})

/**
 * Every fact a claim is read from, and the one claim each combination makes: what runs, what is
 * closed, and what each pull request's state and checks are worth. Written as a table so the three
 * states that are the reader's own move — a question, an approval, failed checks — are pinned
 * rather than implied: a fourth way of asking for the reader, or a pull request that quietly waits
 * again, fails a row here.
 */
const CLAIMS = [
  // A session nothing of the reader's has finished: the pull request alone decides.
  ["nothing at all", {}, undefined, "idle", false],
  [
    "an open pull request whose checks have not started",
    { prs: [pr("open", "pending")] },
    undefined,
    "idle",
    true,
  ],
  [
    "an open pull request with green checks",
    { prs: [pr("open", "success")] },
    undefined,
    "ready",
    true,
  ],
  [
    "an open pull request that has no checks to run",
    { prs: [pr("open", null)] },
    undefined,
    "ready",
    true,
  ],
  [
    "an open pull request with failed checks",
    { prs: [pr("open", "failure")] },
    undefined,
    "waiting",
    true,
  ],
  [
    "two open pull requests, one green and one failed",
    { prs: [pr("open", "success"), pr("open", "failure", 6)] },
    undefined,
    "waiting",
    true,
  ],
  [
    "a draft whose checks are running",
    { prs: [pr("draft", "pending")] },
    undefined,
    "idle",
    true,
  ],
  ["a draft with green checks", { prs: [pr("draft", "success")] }, undefined, "idle", true],
  ["a draft with failed checks", { prs: [pr("draft", "failure")] }, undefined, "idle", true],
  [
    "a draft with failed checks beside an open green one",
    { prs: [pr("draft", "failure"), pr("open", "success", 6)] },
    undefined,
    "ready",
    true,
  ],
  [
    "a merged pull request whose checks failed",
    { prs: [pr("merged", "failure")] },
    undefined,
    "idle",
    false,
  ],
  [
    "an open green pull request beside a run in flight",
    { prs: [pr("open", "success")] },
    "running",
    "working",
    false,
  ],
  [
    "an open failed pull request beside a run in flight",
    { prs: [pr("open", "failure")] },
    "running",
    "working",
    false,
  ],
  [
    "an open failed pull request beside an approval",
    { prs: [pr("open", "failure")] },
    "waiting_for_approval",
    "waiting",
    false,
  ],
  [
    "an open green pull request in a resolved session",
    { prs: [pr("open", "success")], resolvedAt: 5 },
    undefined,
    "resolved",
    false,
  ],
  [
    "an open green pull request with a plan pending",
    { prs: [pr("open", "success")], planPending: true },
    undefined,
    "waiting",
    false,
  ],
]

for (const [name, facts, live, state, prTick] of CLAIMS)
  test(`a session's claim: ${name}`, () => {
    assert.deepEqual(sessionGroup(session(facts), live), { state, prTick })
  })


test("an open question outranks the pull request watching beside it", () => {
  const question = session({ prs: [pr("open", "pending")] })
  assert.deepEqual(sessionGroup(question, "waiting_for_approval", { waiting: true }, 1), {
    state: "waiting",
    prTick: false,
  })
  assert.deepEqual(sessionGroup(question, undefined, { waiting: true }), {
    state: "waiting",
    prTick: false,
  })
})

test("an agent running with no wait is working, whatever its pull requests finished", () => {
  assert.deepEqual(sessionGroup(session({ prs: [pr("open", "success")] }), "running"), {
    state: "working",
    prTick: false,
  })
  assert.deepEqual(sessionGroup(session({ prs: [pr("merged", null)] }), undefined, undefined, 1), {
    state: "working",
    prTick: false,
  })
})

test("a closed session stays closed, its pull requests claiming nothing", () => {
  assert.deepEqual(sessionGroup(session({ resolvedAt: 5, prs: [pr("open", "pending")] })), {
    state: "resolved",
    prTick: false,
  })
  assert.deepEqual(sessionGroup(session({ archived: true, prs: [pr("open", "success")] })), {
    state: "archived",
    prTick: false,
  })
})

test("a session nothing runs and no pull request opens is idle", () => {
  assert.deepEqual(sessionGroup(session()), { state: "idle", prTick: false })
  assert.deepEqual(sessionGroup(session({ prs: [pr("merged", null)] })), {
    state: "idle",
    prTick: false,
  })
})

// A session's claim read as the state it lands in, Resolved and Archived counted as closed.
const group = (...claim) => {
  const { state } = sessionGroup(...claim)
  return state === "resolved" || state === "archived" ? "closed" : state
}

test("a session with a run in flight is Running, so it never reaches Waiting for input", () => {
  assert.equal(
    group(session({ prs: [pr("open", "pending")] }), "running"),
    "working",
    "a pull request's checks wait on the watcher, not on a session its agent runs",
  )
  assert.equal(
    group(session({ prs: [pr("open", "failure")] }), "running"),
    "working",
    "the same for checks that failed while the agent is still at work",
  )
  assert.equal(
    group(session({ planPending: true }), "running"),
    "working",
    "a plan the host hasn't yet recorded the answer to",
  )
  assert.equal(
    group(session(), "running", { waiting: true }),
    "working",
    "a wait mark from a poll the run has since moved past",
  )
  assert.equal(
    group(session({ prs: [pr("draft", "pending")] }), undefined, undefined, 2),
    "working",
    "subagents the host still runs are the session working",
  )
  assert.equal(
    group(session({ resolvedAt: 5 }), "running"),
    "working",
    "a run in flight is the row's primary claim, closed included",
  )
})

test("a session nothing runs for still waits in Waiting for input, or sits Ready, idle or closed", () => {
  assert.equal(
    group(session(), "waiting_for_approval"),
    "waiting",
    "the run is blocked on the user",
  )
  assert.equal(
    group(session(), undefined, { waiting: true }),
    "waiting",
    "the host is silent, and this device sees the approval",
  )
  assert.equal(
    group(session({ planPending: true })),
    "waiting",
    "a plan waits with nothing running",
  )
  assert.equal(
    group(session({ prs: [pr("open", "failure")] })),
    "waiting",
    "red checks wait on a session at rest",
  )
  assert.equal(
    group(session({ prs: [pr("open", "success")] })),
    "ready",
    "a green pull request is the reader's, but nothing is broken",
  )
  assert.equal(group(session()), "idle", "nothing at all")
  assert.equal(group(session({ resolvedAt: 5 })), "closed", "settled and nothing running")
})

test("a row's time is the newest moment, not just the turn's", () => {
  assert.equal(lastActivityAt(session({ updatedAt: 10 })), 10, "the turn's end, alone")
  assert.equal(
    lastActivityAt(session({ updatedAt: 10, prs: [pr("open", "success", 25)] })),
    25,
    "a pull request moving after the turn carries the time",
  )
  assert.equal(
    lastActivityAt(session({ updatedAt: 30, prs: [pr("open", "pending", 25)] })),
    30,
    "an older pull request never drags it back",
  )
  assert.equal(
    lastActivityAt(
      session({ updatedAt: 10, prs: [pr("open", "success", 25), pr("merged", null, 40)] }),
    ),
    40,
    "the newest of several pull requests",
  )
})

test("a resolve carries the time when it is the newest, and a legacy discard still does", () => {
  assert.equal(
    lastActivityAt(session({ updatedAt: 10, resolvedAt: 40, prs: [pr("open", "success", 25)] })),
    40,
    "resolved after everything else",
  )
  assert.equal(
    lastActivityAt(session({ updatedAt: 10, discardedAt: 40 })),
    40,
    "a legacy discard after the turn",
  )
  assert.equal(
    lastActivityAt(session({ updatedAt: 30, resolvedAt: 5, prs: [pr("merged", null, 25)] })),
    30,
    "an older resolve never drags it back",
  )
})

test("a closed session's pull-request stamps do not carry its time", () => {
  // A merge found on a closed session is read after the fact, on the tab's own route; it must not
  // lift a row that has already settled, or reorder the Sessions list and mark it as news.
  assert.equal(
    lastActivityAt(session({ updatedAt: 10, resolvedAt: 20, prs: [pr("merged", null, 90)] })),
    20,
    "a merge newer than the resolve does not carry a resolved session",
  )
  assert.equal(
    lastActivityAt(session({ updatedAt: 10, archived: true, discardedAt: 20, prs: [pr("closed", null, 90)] })),
    20,
    "and it does not carry an archived one either",
  )
})

test("a session this device has never opened shows no dot", () => {
  const activity = lastActivityAt(session({ updatedAt: 10 }))
  assert.equal(hasNews(activity, undefined), false, "no mark, so nothing to compare")
})

test("the read point is the later of the device's mark and the account's status", () => {
  assert.equal(
    readPointOf(100, 500),
    500,
    "a read elsewhere is the point even where this device read earlier",
  )
  assert.equal(
    readPointOf(500, 100),
    500,
    "a render here later than the account's read is the point",
  )
  assert.equal(readPointOf(500, 500), 500, "and either at the same moment is that moment")
  assert.equal(readPointOf(500, undefined), 500, "a mark alone")
  assert.equal(readPointOf(undefined, 500), 500, "a status alone")
  assert.equal(readPointOf(undefined, undefined), undefined, "read nowhere is no point at all")
  assert.equal(hasNews(500, readPointOf(500, undefined)), false, "and a row reads at its own point")
})

test("the dot shows only while activity is newer than the mark", () => {
  const activity = lastActivityAt(session({ updatedAt: 40, prs: [pr("open", "success", 35)] }))
  assert.equal(hasNews(activity, 50), false, "the thread rendered after everything")
  assert.equal(hasNews(activity, 40), false, "the moment the last activity landed counts as read")
  assert.equal(hasNews(activity, 30), true, "something landed since")
})

test("Archived and Resolved outrank every pull request for the colour", () => {
  const claim = (state) => ({ state, prTick: false })
  assert.equal(
    rowTone(session({ archived: true, prs: [pr("open", "pending")] }), claim("archived")),
    "muted",
  )
  assert.equal(
    rowTone(session({ resolvedAt: 5, prs: [pr("draft", "pending")] }), claim("resolved")),
    "success",
  )
})

test("a row's colour follows the section it stands in", () => {
  /** The state and colour one session's row is drawn with: its claim, and the tone behind it. */
  const row = (prs, live) => {
    const facts = session({ prs })
    const claim = sessionGroup(facts, live)
    return { state: claim.state, tone: rowTone(facts, claim) }
  }
  assert.deepEqual(row(undefined, "waiting_for_approval"), {
    state: "waiting",
    tone: "warning",
    // "the run is blocked on the reader"
  })
  assert.deepEqual(row([pr("open", "failure")]), {
    state: "waiting",
    tone: "warning",
    // "the checks are red: the reader's to fix"
  })
  assert.deepEqual(row([pr("open", "success")]), {
    state: "ready",
    tone: "success",
    // "done, and left for review and merge"
  })
  assert.deepEqual(row([pr("open", null)]), {
    state: "ready",
    tone: "success",
    // "nothing to run, nothing wrong"
  })
  assert.deepEqual(row([pr("open", "pending")]), {
    state: "idle",
    tone: "muted",
    // "checks in flight ask nothing of the reader"
  })
  assert.deepEqual(row([pr("draft", "success")]), { state: "idle", tone: "muted" }, "a draft")
  assert.deepEqual(row([pr("draft", "failure")]), {
    state: "idle",
    tone: "muted",
    // "a draft's red checks are the bot's work, not the reader's"
  })
  assert.deepEqual(row(undefined), { state: "idle", tone: "muted" }, "nothing at all")
  assert.deepEqual(row([pr("merged", "failure"), pr("closed", "failure")]), {
    state: "idle",
    tone: "muted",
    // "a finished pull request waits on nothing, its checks or not"
  })
  assert.deepEqual(row([pr("open", "success")], "running"), {
    state: "working",
    tone: "success",
    // "the agent runs beside an open pull request, which stays green"
  })
})

test("a wait on the reader is yellow over the grey its draft would wear", () => {
  const draft = session({ prs: [pr("draft", "success")] })
  assert.equal(
    rowTone(draft, sessionGroup(draft, undefined, { waiting: true })),
    "warning",
    "an open question still wins",
  )
  assert.equal(
    rowTone(draft, sessionGroup(draft, "running")),
    "muted",
    "the agent runs beside it",
  )
})

test("a run is in flight when the host says so, and otherwise when a reply is arriving here", () => {
  // The host answers first: a wait mark this device still holds never outranks a run it reports.
  assert.equal(runInFlight("running", { waiting: true }), true, "the host's run is running")
  assert.equal(
    runInFlight("waiting_for_approval", { streaming: true }),
    false,
    "blocked on the user",
  )
  // With no answer from the host, this device's own newest reply decides.
  assert.equal(runInFlight(undefined, { streaming: true }), true, "a reply arriving here")
  assert.equal(runInFlight(undefined, { streaming: true, waiting: true }), false, "unless it waits")
  assert.equal(runInFlight(undefined, {}), false, "nothing at all")
  assert.equal(runInFlight(undefined, undefined), false, "and a chat with no turn read")
})

/** One `runs/live` answer, as the poll holds it: only the maps these rules read. */
const answer = ({ waiting = {}, ended = {} } = {}) => ({
  sessions: {},
  runIds: {},
  waiting,
  subagents: {},
  waking: {},
  ended,
})

test("a run's end is news the first time this device hears it, and once", () => {
  assert.deepEqual(
    newEnds({}, { s1: 50 }),
    { news: ["s1"], kept: { s1: 50 } },
    "an end this device never noted: a run that ended while the app was closed",
  )
  assert.deepEqual(
    newEnds({ s1: 50 }, { s1: 50 }),
    { news: [], kept: { s1: 50 } },
    "the same end answered again is one dot, not two",
  )
  assert.deepEqual(newEnds({ s1: 50 }, { s1: 90 }).news, ["s1"], "the chat's next run is news again")
  assert.deepEqual(newEnds({ s1: 90 }, { s1: 50 }).news, [], "an end older than the one held is not")
})

test("the ends a device keeps are the newest few, so the record is no row per chat", () => {
  const seen = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`s${i}`, i + 1]))
  const { news, kept } = newEnds(seen, { fresh: 1000 })
  assert.deepEqual(news, ["fresh"], "the new one is news")
  assert.equal(Object.keys(kept).length, 200, "and the record stays bounded")
  assert.equal("s0" in kept, false, "the oldest end is the one let go")
})

test("a session starting to wait on the reader is news once, not on every answer", () => {
  const question = { kind: "question", count: 1 }
  assert.deepEqual(
    newWaits(answer(), answer({ waiting: { s1: question } })),
    ["s1"],
    "the answer that first asks",
  )
  assert.deepEqual(
    newWaits(answer({ waiting: { s1: question } }), answer({ waiting: { s1: question } })),
    [],
    "a wait that was already there is not news again",
  )
})

test("a row's line counts what a session left, and names its branch when it left nothing", () => {
  const branch = { branch: "hermes/cosmic", repos: [], instructions: "" }
  // Nothing filed and nothing shipped: the branch, which is what the row has always said.
  assert.equal(workLine({ worktree: branch }), "hermes/cosmic", "no pull request, no output: the branch")
  assert.equal(workLine({}), undefined, "nothing at all says nothing, and the row is free to say its draft")
  // One pull request is named by its own number, then what was filed beside it.
  assert.equal(
    workLine({ worktree: branch, prs: [pr()], library: { count: 3, at: 1 } }),
    "PR #7 · 3 outputs",
    "one pull request, three outputs",
  )
  assert.equal(
    workLine({ prs: [pr()], library: { count: 1, at: 1 } }),
    "PR #7 · 1 output",
    "one output is said in the singular",
  )
  // A part that is zero is dropped rather than counted as nothing (the user's call).
  assert.equal(workLine({ worktree: branch, prs: [pr()] }), "PR #7", "one pull request, nothing filed")
  // More than one pull request is a count of them, since no single number would speak for the rest.
  assert.equal(
    workLine({ prs: [pr(), { ...pr(), number: 8 }], library: { count: 5, at: 1 } }),
    "2 PRs · 5 outputs",
    "two pull requests, five outputs",
  )
  assert.equal(workLine({ prs: [pr(), { ...pr(), number: 8 }] }), "2 PRs", "two pull requests, nothing filed")
  assert.equal(workLine({ prs: [], library: { count: 2, at: 1 } }), "2 outputs", "files and no pull request")
  // Finished work is still what the session left, so a merged pull request counts.
  assert.equal(workLine({ prs: [pr("merged")] }), "PR #7", "a merged pull request still counts")
  // The branch steps aside once there is a count to give.
  assert.doesNotMatch(
    workLine({ worktree: branch, prs: [pr()], library: { count: 2, at: 1 } }) ?? "",
    /hermes\/cosmic/,
    "the count outranks the branch",
  )
})
