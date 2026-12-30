/**
 * Where a routine stands, as the Routines screens read it (ADR 0242): failing, running, healthy or
 * paused, how many runs in a row failed and the host's own words for the last failure, when it last
 * ran and when it runs next — and the order the list draws routines in. One reader, so a list row, a
 * routine's page and the sidebar's mark cannot disagree about a job.
 *
 * Import-free but for types, so `scripts/test-routine-standing.mjs` runs it as a pure rule; `cron.ts`
 * re-exports the state rules for everything that already reads them from there.
 */
import type { CronRun } from "./cron.ts"
import type { CronJob } from "./hermes.ts"

/** A routine that isn't running now: its host holds it disabled, or its state says it is paused. */
export const isPaused = (job: CronJob) => !job.enabled || job.state === "paused"

/**
 * A job that is failing now: by the streak it is on, or by what its last run answered — the run's own
 * error, or a run that succeeded and whose delivery did not.
 */
export const isFailing = (job: CronJob) =>
  job.failureStreak > 0 || job.lastStatus === "error" || job.lastStatus === "delivery_failed"

/**
 * A routine the sidebar's marker counts: one that is failing and still running. A paused routine
 * keeps the streak it failed with, which is history rather than something the bot is doing now.
 */
export const isFailingNow = (job: CronJob) => !isPaused(job) && isFailing(job)

export type StandingState = "failing" | "running" | "healthy" | "paused"

export interface Standing {
  state: StandingState
  /** How many runs in a row failed: the host's streak, else the runs this device holds. */
  streak: number
  /** The host's words for the last failure, where it said any. */
  error?: string
  /** Whether the last run worked and its delivery did not. */
  deliveryFailed: boolean
  /** When it last ran, in ms. */
  lastAt?: number
  /** When it runs next, in ms; absent while paused or where the host named none. */
  nextAt?: number
}

/** Hermes mixes unix seconds, ms and ISO strings with an offset: a host's time as ms. */
export function toMillis(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value) && value > 0)
    return value < 1e12 ? value * 1000 : value
  if (typeof value === "string" && value) {
    const parsed = Date.parse(value)
    if (!Number.isNaN(parsed)) return parsed
  }
  return undefined
}

/** The runs at the end of `runs` (oldest first) that failed, counted back from the newest. */
function failedInARow(runs: readonly CronRun[]) {
  let count = 0
  for (let index = runs.length - 1; index >= 0; index--) {
    if (runs[index].status !== "failed") break
    count++
  }
  return count
}

/** Where one job stands, from the job the host holds and its runs this device holds, oldest first. */
export function standingOf(job: CronJob, runs: readonly CronRun[] = []): Standing {
  const last = runs.at(-1)
  const lastFailed = [...runs].reverse().find((run) => run.status === "failed")
  const paused = isPaused(job)
  const failing = isFailing(job)
  const running = !paused && (job.state === "running" || last?.status === "running")
  const state: StandingState = paused
    ? "paused"
    : running
      ? "running"
      : failing
        ? "failing"
        : "healthy"
  return {
    state,
    streak: Math.max(job.failureStreak, failing ? Math.max(1, failedInARow(runs)) : 0),
    error: job.lastError || lastFailed?.error || undefined,
    deliveryFailed: job.lastStatus === "delivery_failed",
    lastAt: toMillis(job.lastRunAt) ?? last?.startedAt,
    nextAt: paused ? undefined : toMillis(job.nextRunAt),
  }
}

/** What a failing routine says, once, for its row and its page: the streak, else the last run. */
export function failureWords(standing: Standing) {
  if (standing.deliveryFailed) return "Last delivery failed"
  return standing.streak > 1 ? `Failed ${standing.streak} times in a row` : "Last run failed"
}

/** The headings the list draws, in order, with the state each one holds. */
export const STANDING_GROUPS: readonly {
  key?: "waiting"
  label: string
  holds: readonly StandingState[]
}[] = [
  { key: "waiting", label: "Needs attention", holds: ["failing"] },
  { label: "Up next", holds: ["running", "healthy"] },
  { label: "Paused", holds: ["paused"] },
]

/**
 * The list's order inside a heading: a running routine first, then the one that runs soonest, one
 * with no next run after those, then by name.
 */
export function byStanding<T extends { title: string; standing: Standing }>(a: T, b: T) {
  return (
    Number(b.standing.state === "running") - Number(a.standing.state === "running") ||
    (a.standing.nextAt ?? Infinity) - (b.standing.nextAt ?? Infinity) ||
    a.title.localeCompare(b.title)
  )
}

/**
 * Routines under their headings, empty headings dropped. `ranked` keeps the order the items came in
 * (a search's ranking); otherwise each heading is ordered by `byStanding`.
 */
export function groupByStanding<T extends { title: string; standing: Standing }>(
  items: readonly T[],
  ranked = false,
) {
  return STANDING_GROUPS.map(({ key, label, holds }) => {
    const members = items.filter((item) => holds.includes(item.standing.state))
    return { key, label, items: ranked ? members : members.sort(byStanding) }
  }).filter((group) => group.items.length > 0)
}
