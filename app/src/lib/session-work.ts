/**
 * Where a session stands, read in one place for every screen that draws it — the Code screen's rows
 * and a chat's pill — from what the host and this device already know.
 *
 * `live` is what the plugin's `runs/live` reports of the session's own turn, `local` what this
 * device sees of it (exact here and invisible elsewhere), and `subagents` how many of the session's
 * subagents the host says still work. The session's own run is read first, since it is the primary
 * fact: while the run runs, the session is working, and no wait mark a moment behind it — a plan the
 * host hasn't recorded as answered, an approval the run has moved past — reads it as waiting.
 *
 * The subagents are the other half of what is at work: a background delegation outlives the turn
 * that dispatched it, so a chat whose turn has ended is still working while a subagent it started
 * is, and every screen reads it off the poll it already makes rather than a read per session. A
 * question or an approval still comes first over those, since that is what wants the user.
 *
 * `waking` is the seam between the two halves: a subagent has ended and its wake turn has not
 * started yet, so nothing runs and nothing streams for a beat. The host reports the owed wake
 * (`runs/live`'s `waking`) so that beat still reads working — reading it as idle is what made a
 * session look stalled exactly when the bot was about to resume.
 *
 * One facts object and one ladder: a thread's pill is this answer with no session of its own to be
 * resolved or archived, so the two can't drift.
 *
 * Pure: no clock, and the one value it imports (`pull-state.ts`) is a rule's own — so
 * `scripts/test-session-work.mjs` drives it as a rule.
 */

import { prIsGreen, prIsLive, prWaitsOnReader } from "./pull-state.ts"
import type { LiveRuns } from "./hermes.ts"
import type { Conversation } from "@/lib/db"

/**
 * Where a session stands, as every screen draws it. `ready` is a pull request's own claim — a
 * session has finished and left an open pull request with nothing wrong — so the ladder below never
 * answers it and `sessionGroup` does, where a pull request is put beside the session's facts.
 */
export type SessionState =
  | "working"
  | "waiting"
  | "ready"
  | "idle"
  | "resolved"
  | "archived"

/** A thread's pill: a session's states, plus a reply that failed. */
export type ThreadState = "working" | "waiting" | "failed" | "idle"

/** The session's own run, as the plugin reports it. */
export type LiveTurn = "running" | "waiting_for_approval"

/** What this device sees of the session's turn. */
export interface LocalTurn {
  streaming?: boolean
  waiting?: boolean
}

/** The facts a session's state is read from, beyond the host's and this device's. */
export interface SessionFacts {
  resolvedAt?: number
  /** Archived by the reader: the one mark a chat and a session are put away with (ADR 0235). */
  archived?: boolean
  /** A row the app discarded before the archive had that name; read as archived, never written. */
  discardedAt?: number
  planPending?: boolean
  /** The session's own run, as the plugin reports it. */
  live?: LiveTurn
  /** What this device sees of the turn. */
  local?: LocalTurn
  /** How many of the session's subagents the host still holds at work. */
  subagents?: number
  /** How many of its finished subagents the host still owes the session a wake turn for. */
  waking?: number
}

/** The facts a thread's pill is read from: a reply's own, and the subagents it left working. */
export interface ThreadFacts {
  /** A question or an approval waits on the user here. */
  waiting?: boolean
  /** This device's newest reply is still streaming. */
  streaming?: boolean
  /** The host says a run of this thread is in flight, whoever started it. */
  live?: LiveTurn
  /** This device's newest reply failed. */
  failed?: boolean
  /** How many of the thread's subagents the host still holds at work. */
  subagents?: number
  /** How many of its finished subagents the host still owes the thread a wake turn for. */
  waking?: number
}

const working = (...counts: (number | undefined)[]) => counts.some((count) => (count ?? 0) > 0)

/**
 * Where a session stands. The session's own run is the first rung: while it runs the session is
 * working, and nothing settled or waiting behind it is read. Then an archived or resolved one says
 * so, then what wants the user, then the subagents its turn left running and the wake turn its
 * finished subagents are still owed (a reply streaming here has already been read at the top),
 * then nothing at all.
 *
 * The wake is owed in the window between a subagent ending and its wake turn starting: no live run,
 * no running subagent, and the bot about to resume. Reading that as idle is what made a session
 * appear to stall exactly when it was about to carry on, which is why the host reports it beside
 * the subagents (`runs/live`'s `waking`) rather than the app guessing it from a clock.
 */
export function sessionState(facts: SessionFacts): Exclude<SessionState, "ready"> {
  if (runInFlight(facts.live, facts.local)) return "working"
  if (archivedSession(facts)) return "archived"
  if (facts.resolvedAt) return "resolved"
  if (facts.local?.waiting || facts.live === "waiting_for_approval" || facts.planPending)
    return "waiting"
  if (working(facts.subagents, facts.waking)) return "working"
  return "idle"
}

/**
 * Whether the reader put the session away with an archive: the flag, or the `discardedAt` a device
 * wrote before a session's archive was the same archive a chat has (ADR 0235). One rule, so a row
 * written by an older build reads exactly as one written now.
 */
export function archivedSession(
  facts: Pick<SessionFacts, "archived" | "discardedAt">,
): boolean {
  return Boolean(facts.archived || facts.discardedAt)
}

/**
 * A session the Code list draws under Closed — resolved or archived. Nothing more happens in it, so
 * the list stops asking after its branch: only the session's own screen reads it again, when the
 * user opens it. Read from the marks rather than from `sessionState`, because a session closed
 * while its run is somehow still in flight is closed all the same.
 */
export function closedSession(
  facts: Pick<SessionFacts, "resolvedAt" | "archived" | "discardedAt">,
) {
  return Boolean(facts.resolvedAt || archivedSession(facts))
}

/**
 * Whether the session's own run is in flight — the primary fact every other claim is read against.
 * The host's status answers first: `running` is the run running, so a wait mark this device or an
 * earlier poll still holds never outranks it, and `waiting_for_approval` is the run blocked on the
 * user rather than running. With no answer from the host, this device's own newest reply decides:
 * still streaming is the run running, unless an approval or a question in it waits.
 *
 * Exported because a bot's chat list asks the same question of a chat
 * (`components/chat/bot-chat-row.tsx`), and one rule for both lists is what keeps a chat and its Code
 * row reading alike.
 */
export function runInFlight(live?: LiveTurn, local?: LocalTurn): boolean {
  if (live) return live === "running"
  return Boolean(local?.streaming) && !local?.waiting
}

/**
 * Whether a session's run has finished: it has ended — no run of it is in flight at the host and
 * this device's own reply is not still streaming — and no subagent it left at work still runs.
 *
 * One answer to "is the run over", for every screen that draws what a run still has to do. The
 * two halves arrive at different moments: a turn's end closes its run while a background
 * delegation the turn dispatched carries on, and a run started elsewhere lists at the host before
 * this device streams a word of it. Reading either half alone called a run finished while it was
 * still working — a stop mark on a list the agent was working through, a push saying the run was
 * done while its subagents ran.
 *
 * The host's own status decides first, and its presence is the answer: `waiting_for_approval` is
 * a run still there, blocked on the user, which is not a run that has ended.
 */
export function runFinished(facts: Pick<SessionFacts, "live" | "local" | "subagents">): boolean {
  const inFlight = facts.live !== undefined || Boolean(facts.local?.streaming)
  return !inFlight && !working(facts.subagents)
}

/**
 * The sessions whose run ended since this device last noted one: a moment later than the end held
 * for it, or one no end is held for at all — a run that ended while the app was closed, which is
 * exactly the news a reader coming back wants. Answers the sessions to note, and the ends to keep,
 * bounded to the newest few so a device that runs for months does not grow a record per chat.
 *
 * A chat's dot reads its own clock, which only these moments, its own words and a wait on the
 * reader may move; the host answers the ends, so no gap in its answers can stand in for one
 * (`alerts.ended_runs` publishes them, ADR 0220).
 */
export function newEnds(
  seen: Readonly<Record<string, number>>,
  ends: Readonly<Record<string, number>>,
  keep = 200,
) {
  const news: string[] = []
  const kept: Record<string, number> = { ...seen }
  for (const [session, at] of Object.entries(ends)) {
    if (!(at > (seen[session] ?? 0))) continue
    news.push(session)
    kept[session] = at
  }
  const entries = Object.entries(kept)
  if (entries.length > keep) {
    entries.sort((a, b) => b[1] - a[1])
    return { news, kept: Object.fromEntries(entries.slice(0, keep)) }
  }
  return { news, kept }
}

/**
 * The sessions that started waiting on the reader between two answers of `runs/live` — a question,
 * an approval, a plan. A wait that was already there is not news again: the reader was told when it
 * first landed, and the row keeps saying why for as long as it waits.
 *
 * The first answer for a server notes nothing: without a moment before it, a device cannot tell a
 * wait that just came from one it has carried since the last time the app was open.
 */
export function newWaits(before: LiveRuns, next: LiveRuns): string[] {
  return Object.keys(next.waiting).filter((session) => !(session in before.waiting))
}

/** The slice of a session `sessionGroup` reads: its closure and wait marks, and its pull requests. */
type SessionPrs = Pick<
  Conversation,
  "resolvedAt" | "archived" | "discardedAt" | "planPending" | "prs"
>

/** A session's own moments and its pull requests: what last activity and the unread dot read. */
export type SessionActivity = Pick<
  Conversation,
  "updatedAt" | "resolvedAt" | "archived" | "discardedAt" | "prs"
>

/** Where a Code row's session stands: the group's state, and whether its glyph is a PR's arrow. */
export interface SessionClaim {
  state: SessionState
  prTick: boolean
}

/**
 * Where a Code row's session stands, with its pull requests claimed in: the session's own claim
 * first, then — for a session nothing of its own runs for and nothing asks the reader — what its
 * live pull requests say. A run in flight, a closed mark and a question or an approval all outrank
 * a pull request, so neither a wait mark a run has moved past nor a check that moved while the agent
 * works changes where the row stands.
 *
 * What is left is read off the pull request alone. One the reader has to fix — open, its checks
 * failed — is Waiting for input, since that is the reader's move. One open with nothing wrong is
 * Ready: the session has finished and left its pull request for review and merge, which is neither
 * running nor idle. Everything else about a live pull request — a draft, or checks still running —
 * leaves the session Idle, its row keeping the pull request's arrow so that what it left behind is
 * still read there.
 */
export function sessionGroup(
  conversation: SessionPrs,
  live?: LiveTurn,
  local?: LocalTurn,
  subagents?: number,
  waking?: number,
): SessionClaim {
  const state = sessionState({ ...conversation, live, local, subagents, waking })
  if (state === "working") return { state, prTick: false }
  if (state === "resolved" || state === "archived") return { state, prTick: false }
  // An answer to ask outranks every pull request: the alert glyph is the question, not the arrow.
  if (state === "waiting") return { state, prTick: false }
  const livePrs = (conversation.prs ?? []).filter(prIsLive)
  if (livePrs.some(prWaitsOnReader)) return { state: "waiting", prTick: true }
  if (livePrs.some(prIsGreen)) return { state: "ready", prTick: true }
  return { state: "idle", prTick: livePrs.length > 0 }
}

/**
 * What a row's round icon wears: the colour that says what is needed. A pull request's own row adds
 * the two a state can end in — merged and closed — which a session's row never takes, since a
 * finished pull request claims nothing there.
 */
export type RowTone = "warning" | "success" | "muted" | "merged" | "destructive"

/**
 * The colour behind a Code row's glyph, top rule winning (ADR 0046): Archived grey, Resolved
 * green, then any wait on the reader — a question or an approval (the claim waiting without the
 * pull request's arrow), or an open pull request whose checks failed — then an open pull request
 * with nothing wrong green, which is the state Ready and a run beside one both wear, then
 * everything else at rest grey: a draft, checks still running, and a finished pull request, whose
 * checks wait on nothing.
 */
export function rowTone(conversation: Pick<Conversation, "prs">, claim: SessionClaim): RowTone {
  if (claim.state === "archived") return "muted"
  if (claim.state === "resolved") return "success"
  if (claim.state === "waiting" && !claim.prTick) return "warning"
  const live = (conversation.prs ?? []).filter(prIsLive)
  if (live.some(prWaitsOnReader)) return "warning"
  if (live.some(prIsGreen)) return "success"
  return "muted"
}

/**
 * A session's last activity: the newest of its turn's clock, its resolve and — while it is open —
 * its pull requests' updates, derived from moments that already exist (ADR 0046), never stored, so
 * no field joins sync to carry it. The Code row's trailing time and its dot are this
 * (`session-row.tsx`), while Home's session rows and a chat's dot read a record clock instead
 * (`chat-news.ts`, ADR 0267).
 *
 * An archive carries no clock — it is a flag, as a chat's is (ADR 0235) — so a put-away session is
 * read to its last turn or resolve, and a legacy `discardedAt` still counts as the moment it was
 * written.
 *
 * A closed session's pull requests do not count. A merge found after its session closed is read
 * after the fact, on the project's own route (ADR 0198), so its stamp is a read's moment rather than
 * news: counting it would lift a months-old row to the top of the Sessions list and mark it unread.
 */
export function lastActivityAt(session: SessionActivity): number {
  const settled = Math.max(session.updatedAt, session.resolvedAt ?? 0, session.discardedAt ?? 0)
  if (closedSession(session)) return settled
  return (session.prs ?? []).reduce((newest, pr) => Math.max(newest, pr.at), settled)
}

/**
 * Whether an item holds news: the moment its news is dated by is later than the point it has been
 * read to. This is the one home of the read-point rule every dot site asks, so a read point built
 * from more than one fact is still one answer — the later of this device's mark and the account's
 * status (`read-point.ts`, ADR 0188). An item read nowhere answers no read point at all, so nothing
 * is ever behind it.
 */
export function hasNews(activity: number, readPoint: number | undefined): boolean {
  return readPoint != null && activity > readPoint
}

/**
 * One item's read point, as both facts about a read leave it — the rule `hasNews` is asked with. A
 * list asks one lookup over the rows it holds rather than reading either store itself.
 */
export type ReadPoint = (itemId: string) => number | undefined

/**
 * The read point the two facts make: the later of this device's **read mark** — the moment its own
 * screen had the item rendered here — and the account's **read status** — the moment it was read on
 * any device. A pulled status is never adopted into the marks, so the two stay different claims and
 * the later one is what a dot measures; an item read nowhere has no point at all, which is what
 * keeps a row that has never been read from drawing news.
 */
export function readPointOf(
  mark: number | undefined,
  status: number | undefined,
): number | undefined {
  if (mark === undefined && status === undefined) return undefined
  return Math.max(mark ?? 0, status ?? 0)
}

/**
 * A thread's state as its card draws it: the session's own ladder, with no session of its own to be
 * resolved or archived, and a reply that failed saying so only once nothing of the thread's is at
 * work. A subagent still writing is the thread still working, and its failure is the turn that is
 * already over.
 */
export function threadState(thread: ThreadFacts): ThreadState {
  const state = sessionState({
    local: { streaming: thread.streaming, waiting: thread.waiting },
    live: thread.live,
    subagents: thread.subagents,
    waking: thread.waking,
  })
  if (state === "working" || state === "waiting") return state
  return thread.failed ? "failed" : "idle"
}

/** Things counted the way a row counts them: "1 output", "3 outputs". */
const counted = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`

/**
 * What a Code row's line says of the work a session left: the pull requests it opened and the files
 * it filed, or — when it left neither — the branch it worked on. One pull request is named by its
 * own number, since that is what a reader looks up; more than one is a count, because no single
 * number would speak for the rest. A part that is zero is dropped rather than counted as nothing.
 * Every pull request the session has counts, finished ones included: the line says what it left, not
 * what still waits on the reader.
 */
export function workLine(
  session: Pick<Conversation, "prs" | "library" | "worktree">,
): string | undefined {
  const prs = session.prs ?? []
  const outputs = session.library?.count ?? 0
  if (!prs.length && !outputs) return session.worktree?.branch
  const pull = !prs.length
    ? undefined
    : prs.length === 1
      ? `PR #${prs[0].number}`
      : counted(prs.length, "PR")
  return [pull, outputs ? counted(outputs, "output") : undefined]
    .filter((part): part is string => Boolean(part))
    .join(" · ")
}
