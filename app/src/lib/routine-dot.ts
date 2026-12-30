/**
 * This device's record of what the Routines row's dot knows: per bot, whether any routine of it was
 * failing — and not paused — at that bot's last answer, and the moment of that answer. It is the
 * device's own, one `deviceRecord` (`store.ts`): read once, written whole, subscribe-able so the
 * sidebar re-draws when an answer lands — and it never reaches the account.
 *
 * The dot is a state rather than news (ADR 0201): opening the Routines screen does not clear it. It
 * is learned two ways, both writing here — the screen's own reads as they land (`noteRoutineState`,
 * called by the routines reads door) and a slow pass that asks every enabled bot for its jobs alone,
 * no more than once every `ROUTINE_DOT_MS` per bot (`passRoutineDot`, run by the sidebar).
 *
 * Each bot's moment is its own, so one bot's read postpones only that bot's next ask: a bot answered
 * a minute ago is not read again because another bot is due, and the pass asks only the bots whose
 * entry is missing or old. A bot that did not answer keeps the entry it had — on a phone that lost
 * its signal, silence must not read as recovery — and its own moment is unchanged, so the next pass
 * asks it again. A bot this device no longer enables stops counting even while its stored entry still
 * says failing: the dot is a fact about the bots the app draws now.
 */

import { useLiveQuery } from "dexie-react-hooks"

import { isFailingNow, syncJobs } from "./cron.ts"
import { listEnabledProfiles, type Profile } from "./db.ts"
import { ROUTINE_DOT_MS } from "./freshness.ts"
import type { CronJob } from "./hermes.ts"
import { usePoll } from "./poll.ts"
import { deviceRecord } from "./store.ts"

export const KEY = "gots:routine-failing"

/** What the Routines row says where it cannot draw its dot: a state, not news (ADR 0201). */
export const ROUTINE_FAILING = "A routine is failing"

/** One bot's answer: whether any of its routines was failing, and when its host said so. */
export interface BotFailing {
  failing: boolean
  /** The moment of the answer that wrote it; zero for an entry nothing wrote. */
  at: number
}

/** What this device last answered about each bot's routines. */
export interface DotRecord {
  /** Per bot id, the answer its host gave and the moment it gave it. */
  bots: Record<string, BotFailing>
}

const nothing = (): DotRecord => ({ bots: {} })

/**
 * The record as it is stored, or as it was handed over: every bot entry this build understands is
 * kept, and anything else is no claim at all rather than a guess. Never throws.
 */
export function parseRecord(stored: string | null): DotRecord {
  try {
    const value: unknown = JSON.parse(stored ?? "{}")
    if (!value || typeof value !== "object" || Array.isArray(value)) return nothing()
    const { bots } = value as { bots?: unknown }
    const record = nothing()
    if (bots && typeof bots === "object" && !Array.isArray(bots)) {
      for (const [botId, entry] of Object.entries(bots)) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue
        const { failing, at } = entry as { failing?: unknown; at?: unknown }
        if (typeof failing !== "boolean") continue
        record.bots[botId] = {
          failing,
          at: typeof at === "number" && Number.isFinite(at) && at > 0 ? at : 0,
        }
      }
    }
    return record
  } catch {
    return nothing()
  }
}

const record = deviceRecord(KEY, parseRecord, nothing, (stored, next) => {
  // A second window may have answered since this one loaded: keep the newer answer per bot, never
  // move a bot's entry back in time.
  const bots = { ...stored.bots }
  for (const [botId, entry] of Object.entries(next.bots)) {
    const held = bots[botId]
    if (!held || entry.at > held.at) bots[botId] = entry
  }
  return { bots }
})

const write = record.set

/**
 * Whether any of these bots is due a read: one this device has no entry for, or one whose own answer
 * is a full pace old. Each bot's moment is its own, so an answer for one never postpones another's.
 */
export function isStale(
  record: DotRecord,
  enabledIds: readonly string[],
  now = Date.now(),
): boolean {
  return enabledIds.some((botId) => {
    const entry = record.bots[botId]
    return !entry || entry.at <= 0 || now - entry.at >= ROUTINE_DOT_MS
  })
}

/** Whether any of these bots — the enabled ones the app draws — is failing by the record. */
export function failingIn(record: DotRecord, enabledIds: readonly string[]): boolean {
  return enabledIds.some((botId) => record.bots[botId]?.failing === true)
}

/** One bot's answer, as a pass or a screen's read hands it over: its flag and its own moment. */
export type FailingAnswer = BotFailing

/**
 * The record these answers leave: an answer replaces its bot's entry only where it is later than the
 * one already stored — a screen's read at t+1 is never moved back to a pass's t — a bot left out
 * keeps the entry it had, and no bot outside `answers` is touched.
 */
export function withAnswers(
  record: DotRecord,
  answers: Readonly<Record<string, FailingAnswer>>,
): DotRecord {
  const bots = { ...record.bots }
  for (const [botId, answer] of Object.entries(answers)) {
    const held = bots[botId]
    if (held && held.at >= answer.at) continue
    bots[botId] = answer
  }
  return { bots }
}

/** Every answer this device holds, as one snapshot; a write gives a new one. */
export const routineDotSnapshot = (): DotRecord => record.get()

/**
 * Record what one bot's read just answered: whether any of its jobs is failing now — a routine that
 * is failing and not paused, since a paused routine's streak is history rather than news. The
 * routines reads door calls this after a successful read, and `at` is that answer's moment — what a
 * screen has just seen postpones that bot's own next ask as surely as the pass's own answer would.
 */
export function noteRoutineState(botId: string, jobs: readonly CronJob[], at = Date.now()) {
  write(withAnswers(record.get(), { [botId]: { failing: jobs.some(isFailingNow), at } }))
}

/** How a pass reads one bot's jobs, and what it calls the hour: both a seam a test drives. */
export interface PassOptions {
  /** The jobs-only read; `syncJobs`'s own unless a caller hands over another. */
  read?: (profile: Profile) => Promise<CronJob[]>
  /** The clock the pass measures its pace by. */
  now?: () => number
}

/** A pass in flight, so a second mount during it starts nothing. */
let passing = false

/**
 * One pass: every bot due a read, jobs alone, one at a time. It asks only the bots whose own entry is
 * missing or a full `ROUTINE_DOT_MS` old, so one bot's answer never makes another bot's pass due; a
 * second mount during a pass asks nothing, since the guard inside is what it meets.
 *
 * A bot the pass could not reach keeps the entry and the moment it had, so the next pass asks it
 * again. Every answer a pass got is written once, at its end, each entry carrying the moment that
 * bot's read answered.
 */
export async function passRoutineDot(
  bots: readonly Profile[],
  { read = syncJobs, now = Date.now }: PassOptions = {},
): Promise<void> {
  if (passing) return
  const held = record.get()
  const at = now()
  const due = bots.filter((bot) => isStale(held, [bot.id], at))
  if (due.length === 0) return
  passing = true
  try {
    const answers: Record<string, FailingAnswer> = {}
    for (const bot of due) {
      try {
        const jobs = await read(bot)
        answers[bot.id] = { failing: jobs.some(isFailingNow), at: now() }
      } catch {
        // No answer at all: this bot keeps the entry and the moment it had.
      }
    }
    if (Object.keys(answers).length > 0) write(withAnswers(record.get(), answers))
  } finally {
    passing = false
  }
}

/**
 * Whether any enabled bot has a failing routine — the news the sidebar's Routines row wears. Read
 * from this device's record alone: the screen's own reads and `useRoutineDotPass` are what keep it
 * current, and opening the Routines screen clears nothing.
 */
export function useRoutineDot(): boolean {
  const state = record.use()
  const bots = useLiveQuery(listEnabledProfiles, [])
  return failingIn(
    state,
    (bots ?? []).map((bot) => bot.id),
  )
}

/**
 * Arms the Routines row's slow pass: on the app opening, and every `ROUTINE_DOT_MS` while it is
 * open and on screen. Mounted once by the app shell rather than by the sidebar's list, since a phone
 * holds that list in a drawer — the pass is about the app being open, not the list being drawn.
 */
export function useRoutineDotPass(): void {
  const bots = useLiveQuery(listEnabledProfiles, [])
  // Keyed by the set's ids, not the array's identity: a bot renamed re-registers nothing.
  const ids = bots?.map((bot) => bot.id).join("|")
  const held = bots ?? []
  usePoll(() => void passRoutineDot(held), ROUTINE_DOT_MS, [ids], {
    active: Boolean(bots?.length),
  })
}
