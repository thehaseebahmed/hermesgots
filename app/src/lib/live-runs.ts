/**
 * What each bot's runs are doing (`GET /runs/live`): sessions in flight, what waits on the reader and
 * why, helpers still at work, and when each run last ended. Read on the host stream's runs and
 * session frames, and otherwise polled every few seconds for the bots a screen watches, one poll per
 * bot however many screens ask.
 */
import { useEffect, useSyncExternalStore } from "react"

import type { Profile } from "@/lib/db"
import { equal } from "@/lib/equal"
import { READ_TIMEOUT_MS, RUNS_MS, SAFETY_MS } from "@/lib/freshness"
import { hostOriginUrl, profileSlugOf } from "@/lib/host-url"
import { BudgetSkipped, BACKGROUND_LIMIT } from "@/lib/host-budget"
import {
  frameWakes,
  hostWorkState,
  onHostFrame,
  subscribeHostStream,
  useHostStream,
} from "@/lib/host-stream"
import { pluginCall } from "@/lib/plugin-info"
import { onWake } from "@/lib/wake"

import { reasonText, type WaitingReason } from "./wait-text"

export { reasonText, type WaitingReason }

/** A command nobody approved was blocked; a question nobody answered let the bot go on. */
export interface RanOut {
  kind: "question" | "approval"
  at: number
}

/** A command a chat's bot left running in the background, such as a dev server. */
export interface BackgroundJob {
  id: string
  description: string
}

export interface LiveRuns {
  /** Sessions with a turn in flight, by Hermes session id. */
  running: Set<string>
  /** The run in flight for each session, by Hermes session id, so a chat can join it. */
  runs: Record<string, string>
  /** Sessions whose run is held on a command approval, which waits on the reader. */
  approval: Set<string>
  /** What each session waits on, and when its prompt runs out on this device's clock, if it does. */
  waiting: Record<string, WaitingReason & { project?: string; endsAt?: number }>
  /** The last prompt of each session nobody answered in time, and when, in ms by the host's clock. */
  ranOut: Record<string, RanOut>
  subagents: Record<string, number>
  /** Each session's background jobs. They leave it at rest: a dev server can run for days. */
  jobs: Record<string, BackgroundJob[]>
  /** Sessions between a helper ending and the wake turn it starts, still working. */
  waking: Record<string, number>
  /** When each session's run last really ended, in ms; what the unread dot reads. */
  ended: Record<string, number>
}

export const NO_RUNS: LiveRuns = {
  running: new Set(),
  runs: {},
  approval: new Set(),
  waiting: {},
  ranOut: {},
  subagents: {},
  jobs: {},
  waking: {},
  ended: {},
}

const object = (value: unknown) =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {}

/**
 * How far a host's clock runs from this one's, in ms. A few seconds is the answer's own travel, and
 * the rest goes in steps of ten, so a poll's jitter never makes one answer look like another.
 */
function skewOf(now: unknown) {
  const skew = typeof now === "number" ? now - Date.now() : 0
  return Math.abs(skew) < 5_000 ? 0 : Math.round(skew / 10_000) * 10_000
}

/** Reads the plugin's answer, keeping only what this build knows how to say. */
export function parseLiveRuns(body: unknown): LiveRuns {
  const raw = object(body)
  const sessions = Object.entries(object(raw.sessions))
  const holding = (status: string) =>
    new Set(sessions.filter(([, said]) => said === status).map(([id]) => id))
  const running = holding("running")
  const approval = holding("waiting_for_approval")
  const waiting: LiveRuns["waiting"] = {}
  const skew = skewOf(raw.now)
  for (const [id, value] of Object.entries(object(raw.waiting))) {
    const wait = object(value)
    const project = typeof wait.project === "string" ? wait.project : undefined
    if (wait.kind === "question")
      waiting[id] = {
        kind: "question",
        count: typeof wait.count === "number" ? wait.count : 1,
        project,
      }
    else if (wait.kind === "approval")
      waiting[id] = {
        kind: "approval",
        command: typeof wait.command === "string" ? wait.command : undefined,
        project,
      }
    else if (wait.kind === "plan") waiting[id] = { kind: "plan", project }
    else if (wait.kind === "stalled")
      waiting[id] = {
        kind: "stalled",
        reason: typeof wait.reason === "string" ? wait.reason : "The run stopped.",
        project,
      }
    if (waiting[id] && typeof wait.ends_at === "number") waiting[id].endsAt = wait.ends_at - skew
  }
  const ranOut: LiveRuns["ranOut"] = {}
  for (const [id, value] of Object.entries(object(raw.ran_out))) {
    const { kind, at } = object(value)
    if ((kind === "question" || kind === "approval") && typeof at === "number")
      ranOut[id] = { kind, at }
  }
  const counts = (value: unknown) =>
    Object.fromEntries(
      Object.entries(object(value)).filter(
        (entry): entry is [string, number] => typeof entry[1] === "number" && entry[1] > 0,
      ),
    )
  const jobs: LiveRuns["jobs"] = {}
  for (const [id, list] of Object.entries(object(raw.jobs))) {
    const read = (Array.isArray(list) ? list : []).flatMap((one): BackgroundJob[] => {
      const { id: job, description } = object(one)
      return typeof job === "string" && typeof description === "string"
        ? [{ id: job, description }]
        : []
    })
    if (read.length) jobs[id] = read
  }
  const runs: Record<string, string> = {}
  for (const [id, run] of Object.entries(object(raw.run_ids))) {
    if (typeof run === "string" && run) runs[id] = run
  }
  return {
    running,
    runs,
    approval,
    waiting,
    ranOut,
    subagents: counts(raw.subagents),
    jobs,
    waking: counts(raw.waking),
    ended: counts(raw.ended),
  }
}

function sameSet(a: Set<string>, b: Set<string>) {
  if (a.size !== b.size) return false
  for (const item of a) if (!b.has(item)) return false
  return true
}

/** Whether two live-runs snapshots carry the same state, so identical polls announce nothing. */
export function sameLiveRuns(a: LiveRuns | undefined, b: LiveRuns): boolean {
  if (!a) return false
  return (
    sameSet(a.running, b.running) &&
    sameSet(a.approval, b.approval) &&
    equal(a.runs, b.runs) &&
    equal(a.waiting, b.waiting) &&
    equal(a.ranOut, b.ranOut) &&
    equal(a.subagents, b.subagents) &&
    equal(a.jobs, b.jobs) &&
    equal(a.waking, b.waking) &&
    equal(a.ended, b.ended)
  )
}

/**
 * The host's answer with the sessions this device expects at work counted as running. The returned
 * snapshot shares the host's other sets.
 */
export function withExpected(host: LiveRuns, expected?: Iterable<string>): LiveRuns {
  if (!expected) return host
  const running = new Set(host.running)
  let added = false
  for (const session of expected) {
    if (running.has(session)) continue
    running.add(session)
    added = true
  }
  return added ? { ...host, running } : host
}

/** A session this device counts at work: holds an open chat claims and stamps a send leaves. */
interface Marks {
  /** Holds an open chat claims while it works: counted until released. */
  held: number
  /** When a send's run was accepted: each counts until a host answer asked after it arrives. */
  seen: number[]
}

const counted = (marks: Marks) => marks.held > 0 || marks.seen.length > 0

/** Sessions this device expects at work, by bot id. */
const expected = new Map<string, Map<string, Marks>>()
let expectedRev = 0

function bump() {
  expectedRev += 1
  announce()
}

function prune(botId: string, session: string) {
  const held = expected.get(botId)
  const marks = held?.get(session)
  if (!held || !marks || counted(marks)) return
  held.delete(session)
  if (!held.size) expected.delete(botId)
}

/**
 * Counts the session working in the snapshots the lists read, until the returned function releases
 * it. The host's own answer stays untouched, so a chat driver never reads its own expectation.
 */
export function expectWorking(botId: string, session: string): () => void {
  const held = expected.get(botId) ?? new Map<string, Marks>()
  expected.set(botId, held)
  const marks = held.get(session) ?? { held: 0, seen: [] }
  held.set(session, marks)
  if (!counted(marks)) bump()
  marks.held += 1
  let released = false
  return () => {
    if (released) return
    released = true
    const before = counted(marks)
    marks.held -= 1
    if (!counted(marks)) prune(botId, session)
    if (before && !counted(marks)) bump()
  }
}

/**
 * Counts the session working until a `/runs/live` answer asked after the stamp arrives: the send's
 * run was accepted then, so the host's own answer either names it or has already ended it.
 */
export function expectWorkingUntilSeen(botId: string, session: string, at = Date.now()): void {
  const held = expected.get(botId) ?? new Map<string, Marks>()
  expected.set(botId, held)
  const marks = held.get(session) ?? { held: 0, seen: [] }
  held.set(session, marks)
  if (!counted(marks)) bump()
  marks.seen.push(at)
}

/** Drops a session's send stamps at once: its turn ended or was refused, so nothing holds it. */
export function settleWorking(botId: string, session: string) {
  const marks = expected.get(botId)?.get(session)
  if (!marks || !marks.seen.length) return
  marks.seen = []
  if (!counted(marks)) {
    prune(botId, session)
    bump()
  }
}

/** Drops the stamps a host answer asked at `askedAt` covers, saying whether any went. */
function dropSeenMarks(botId: string, askedAt: number): boolean {
  const held = expected.get(botId)
  if (!held) return false
  let dropped = false
  for (const [session, marks] of held) {
    if (!marks.seen.length) continue
    const left = marks.seen.filter((stamp) => stamp >= askedAt)
    if (left.length === marks.seen.length) continue
    marks.seen = left
    dropped = true
    prune(botId, session)
  }
  if (dropped) expectedRev += 1
  return dropped
}

const answers = new Map<string, LiveRuns>()

/** Watched bots by id, each holder counted so every screen sharing a bot shares one watch. */
interface BotWatch {
  count: number
}

interface OriginWatch {
  host: string
  bots: Set<string>
  timer?: ReturnType<typeof setTimeout>
  waitTimer?: ReturnType<typeof setTimeout>
  fallback: boolean
  pending: boolean
  frames: Map<string, () => void>
  busy: boolean
  cursor: number
}

/** A host's `/info` answers in a moment; if it doesn't, per-bot polling starts rather than waiting. */
const STATE_WAIT_MS = 250

const watchers = new Map<string, BotWatch>()
const origins = new Map<string, OriginWatch>()
const listeners = new Set<() => void>()

function subscribeRuns(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function announce() {
  for (const listener of listeners) listener()
}

const answerListeners = new Map<string, Set<(live: LiveRuns) => void>>()

/**
 * Hears every answer this bot's host gives, the ones that say what the last did included, which the
 * hooks below never announce. Returns the cleanup.
 */
export function onRunsAnswer(botId: string, listener: (live: LiveRuns) => void) {
  const held = answerListeners.get(botId) ?? new Set()
  answerListeners.set(botId, held)
  held.add(listener)
  return () => {
    held.delete(listener)
    if (!held.size && answerListeners.get(botId) === held) answerListeners.delete(botId)
  }
}

const known = new Map<string, Profile>()
/** When each bot's last accepted answer was asked for, so an older answer never overwrites a newer. */
const askedLatest = new Map<string, number>()

function applyRunsAnswer(botId: string, body: unknown, askedAt: number) {
  if (askedAt < (askedLatest.get(botId) ?? 0)) return
  askedLatest.set(botId, askedAt)
  const next = parseLiveRuns(body)
  const changed = !sameLiveRuns(answers.get(botId), next)
  if (changed) answers.set(botId, next)
  const dropped = dropSeenMarks(botId, askedAt)
  if (changed || dropped) announce()
  const answer = answers.get(botId) ?? next
  for (const listener of answerListeners.get(botId) ?? []) listener(answer)
}

/** Frame-driven reads share one request per bot: overlapping frames ask again once, not in parallel. */
const runsReads = new Map<string, { running: Promise<"done" | "skipped">; again: boolean }>()

function readBotRuns(botId: string, background = false): Promise<"done" | "skipped"> {
  const bot = known.get(botId)
  if (!bot || !watchers.has(botId)) return Promise.resolve("done")
  if (document.visibilityState === "hidden") return Promise.resolve("done")
  const heldRead = runsReads.get(botId)
  if (heldRead) {
    heldRead.again = true
    return heldRead.running
  }
  const state = { running: Promise.resolve<"done" | "skipped">("done"), again: false }
  state.running = (async () => {
    // When this read is asked for: a stamp placed before it is covered by what it answers.
    const askedAt = Date.now()
    let outcome: "done" | "skipped" = "done"
    try {
      const body = await pluginCall(bot, "/runs/live", {
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
        ...(background ? { background: true } : {}),
      })
      if (!watchers.has(botId)) return outcome
      applyRunsAnswer(botId, body, askedAt)
    } catch (error) {
      if (error instanceof BudgetSkipped) outcome = "skipped"
      // An older plugin or an unreachable host: the last answer stands until one comes.
    } finally {
      if (runsReads.get(botId) === state) runsReads.delete(botId)
      if (state.again && watchers.has(botId)) {
        state.again = false
        void readBotRuns(botId, background)
      }
    }
    return outcome
  })()
  runsReads.set(botId, state)
  return state.running
}

async function readOriginPerBot(origin: OriginWatch, background: boolean) {
  const ids = [...origin.bots].filter((id) => watchers.has(id) && known.has(id))
  if (!ids.length) return
  // Rotate through the bots in two background slots at a time, so every bot is read across ticks
  // without exceeding the budget, and a skipped bot goes first on the next tick.
  let next = origin.cursor % ids.length
  let skipped = false
  let left = ids.length
  const take = () => {
    if (skipped || left <= 0) return undefined
    for (let step = 0; step < ids.length; step++) {
      const at = (next + step) % ids.length
      const id = ids[at]
      if (!watchers.has(id) || !known.has(id)) continue
      next = (at + 1) % ids.length
      left -= 1
      return id
    }
    return undefined
  }
  const worker = async () => {
    for (;;) {
      const id = take()
      if (id === undefined) return
      const outcome = await readBotRuns(id, background)
      if (outcome === "skipped") {
        skipped = true
        origin.cursor = ids.indexOf(id)
        return
      }
      origin.cursor = next
    }
  }
  await Promise.all(Array.from({ length: Math.min(BACKGROUND_LIMIT, ids.length) }, worker))
}

async function readOriginBatch(origin: OriginWatch, defaultBot: Profile) {
  const bots = [...origin.bots]
    .map((id) => known.get(id))
    .filter((bot): bot is Profile => Boolean(bot))
  if (!bots.length) return
  const query = new URLSearchParams()
  for (const bot of bots) query.append("profile", profileSlugOf(bot))
  const askedAt = Date.now()
  try {
    const body = (await pluginCall(defaultBot, `/host/runs/live?${query.toString()}`, {
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      background: true,
    })) as { profiles?: unknown }
    const profiles = object(body?.profiles)
    for (const bot of bots) {
      if (!watchers.has(bot.id)) continue
      const answer = profiles[profileSlugOf(bot)]
      if (!answer || typeof answer !== "object") continue
      applyRunsAnswer(bot.id, answer, askedAt)
    }
  } catch {
    // An older plugin or an unreachable host: the last answer stands until one comes.
  }
}

function scheduleOrigin(origin: OriginWatch, delay: number) {
  clearTimeout(origin.timer)
  origin.timer = setTimeout(() => {
    origin.timer = undefined
    void tickOrigin(origin)
  }, delay)
}

async function tickOrigin(origin: OriginWatch) {
  if (origins.get(origin.host) !== origin) return
  let state = hostWorkState(origin.host)
  if (!state.ready) {
    if (!origin.fallback) {
      if (origin.waitTimer === undefined)
        origin.waitTimer = setTimeout(() => {
          origin.waitTimer = undefined
          origin.fallback = true
          void tickOrigin(origin)
        }, STATE_WAIT_MS)
      return
    }
    state = { ready: true, stream: false, batch: false }
  } else {
    clearTimeout(origin.waitTimer)
    origin.waitTimer = undefined
    origin.fallback = false
  }
  if (origin.busy) return
  origin.busy = true
  try {
    if (document.visibilityState === "visible") {
      if (state.stream) await readOriginPerBot(origin, true)
      else if (state.batch && state.defaultBot) await readOriginBatch(origin, state.defaultBot)
      else await readOriginPerBot(origin, true)
    }
  } finally {
    origin.busy = false
  }
  if (origins.get(origin.host) !== origin) return
  if (origin.pending) {
    origin.pending = false
    void tickOrigin(origin)
    return
  }
  const next = hostWorkState(origin.host)
  scheduleOrigin(origin, next.stream ? SAFETY_MS : RUNS_MS)
}

function kickOrigin(origin: OriginWatch) {
  clearTimeout(origin.timer)
  origin.timer = undefined
  if (origin.busy) {
    origin.pending = true
    return
  }
  void tickOrigin(origin)
}

let hearingHost = false
let stopHost: (() => void) | undefined

const onHostChange = () => {
  for (const origin of [...origins.values()]) {
    const state = hostWorkState(origin.host)
    if (!state.ready) continue
    if (origin.timer === undefined) {
      void tickOrigin(origin)
      continue
    }
    scheduleOrigin(origin, state.stream ? SAFETY_MS : RUNS_MS)
  }
}

function syncHostListener() {
  const wanted = origins.size > 0
  if (wanted === hearingHost) return
  hearingHost = wanted
  if (wanted) {
    stopHost = subscribeHostStream(onHostChange)
    return
  }
  stopHost?.()
  stopHost = undefined
}

function attachBot(bot: Profile): OriginWatch {
  const host = hostOriginUrl(bot.baseUrl)
  let origin = origins.get(host)
  if (!origin) {
    origin = { host, bots: new Set(), frames: new Map(), busy: false, fallback: false, pending: false, cursor: 0 }
    origins.set(host, origin)
  }
  if (origin.bots.has(bot.id)) return origin
  origin.bots.add(bot.id)
  origin.frames.set(
    bot.id,
    onHostFrame(bot.id, (frame) => {
      if (!frameWakes(frame, ["runs", "session"])) return
      void readBotRuns(bot.id)
    }),
  )
  syncHostListener()
  return origin
}

function detachBot(botId: string) {
  for (const origin of [...origins.values()]) {
    if (!origin.bots.delete(botId)) continue
    origin.frames.get(botId)?.()
    origin.frames.delete(botId)
    if (origin.bots.size > 0) return
    clearTimeout(origin.timer)
    clearTimeout(origin.waitTimer)
    origins.delete(origin.host)
    syncHostListener()
    return
  }
}

/** Asks for this bot's runs again now, after the reader did something that moves one. */
export function refreshRuns(bot: Profile) {
  if (!watchers.has(bot.id)) return
  known.set(bot.id, bot)
  const origin = origins.get(hostOriginUrl(bot.baseUrl))
  void readBotRuns(bot.id)
  if (origin?.timer !== undefined)
    scheduleOrigin(origin, hostWorkState(origin.host).stream ? SAFETY_MS : RUNS_MS)
}

// Nothing is read while the app is out of view, so coming back to it reads at once rather than
// drawing the bots as they were for the rest of a poll's wait.
onWake(() => {
  for (const origin of [...origins.values()]) {
    if (hostWorkState(origin.host).ready) kickOrigin(origin)
  }
})

const EMPTY_RUNS = new Map<string, LiveRuns>()
interface Cached {
  ids: string[]
  from: (LiveRuns | undefined)[]
  /** The expectation count the map was made at, so a changed mark rebuilds it. */
  rev: number
  map: Map<string, LiveRuns>
}
const snapshots = new Map<string, Cached>()

function snapshotFor(key: string, merge: boolean): Map<string, LiveRuns> {
  if (!key) return EMPTY_RUNS
  const ids = key.split(",")
  const at = `${merge ? "local" : "host"}|${key}`
  const cached = snapshots.get(at)
  const rev = merge ? expectedRev : 0
  if (
    cached &&
    cached.rev === rev &&
    cached.ids.length === ids.length &&
    cached.ids.every((id, i) => id === ids[i] && cached.from[i] === answers.get(id))
  )
    return cached.map
  const from = ids.map((id) => answers.get(id))
  const map = new Map(
    ids.map((id, i): [string, LiveRuns] => {
      const host = from[i] ?? NO_RUNS
      return [id, withExpected(host, merge ? expected.get(id)?.keys() : undefined)]
    }),
  )
  snapshots.set(at, { ids, from, rev, map })
  return map
}

function useRuns(bots: Profile[], merge: boolean): Map<string, LiveRuns> {
  const key = bots.map((bot) => bot.id).join(",")
  useHostStream(bots)
  // The newest copy of each bot, so a poll reads its current address and key.
  for (const bot of bots) known.set(bot.id, bot)
  // Keyed by the bots' ids: a new array of the same bots is the same watch.
  useEffect(() => {
    const watching = key ? key.split(",") : []
    const touched = new Set<OriginWatch>()
    for (const id of watching) {
      const bot = known.get(id)
      if (!bot) continue
      const watch = watchers.get(bot.id)
      if (watch) watch.count += 1
      else {
        watchers.set(bot.id, { count: 1 })
        touched.add(attachBot(bot))
      }
    }
    for (const origin of touched) kickOrigin(origin)
    return () => {
      for (const id of watching) {
        const watch = watchers.get(id)
        if (!watch) continue
        watch.count -= 1
        if (watch.count > 0) continue
        watchers.delete(id)
        detachBot(id)
        // Nothing watches this bot now. Its copy and last answer go too, unless a screen takes it up
        // again soon, as moving between places does, so a removed bot leaves nothing behind.
        setTimeout(() => {
          if (watchers.has(id)) return
          known.delete(id)
          answers.delete(id)
          askedLatest.delete(id)
          for (const k of snapshots.keys())
            if (snapshots.get(k)?.ids.includes(id)) snapshots.delete(k)
        }, RUNS_MS)
      }
    }
  }, [key])
  return useSyncExternalStore(subscribeRuns, () => snapshotFor(key, merge))
}

/** The runs of the bots named, polled while the calling screen shows. */
export function useLiveRuns(bots: Profile[]): Map<string, LiveRuns> {
  return useRuns(bots, true)
}

/**
 * The host's own answers for the bots named, with no session this device expects added. A chat
 * driver reads these, so its own expectation never reads back to it as the host's work.
 */
export function useHostRuns(bots: Profile[]): Map<string, LiveRuns> {
  return useRuns(bots, false)
}
