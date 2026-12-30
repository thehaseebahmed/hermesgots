/**
 * The words a routine's times are said in on the Routines screens (ADR 0242): the next run as a day
 * and a clock over how far off it is, and how long a run took. Free of the store and the screens, so
 * `scripts/test-routine-words.mjs` runs it as a pure rule.
 */
import { formatRelative } from "./relative.ts"
import type { Standing } from "./routine-standing.ts"

const DAY = 24 * 60 * 60_000

// Built once: a run list asks both on every row it draws.
const CLOCK = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit" })
const DATE = new Intl.DateTimeFormat([], { weekday: "short", day: "numeric", month: "short" })

/** Midnight of the day `time` falls on, on this device's clock. */
function dayStart(time: number): number {
  const day = new Date(time)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

/** "Today", "Yesterday", "Tomorrow", else the date: "Mon, Dec 7". */
export function dayWords(time: number, now: number): string {
  const diff = Math.round((dayStart(now) - dayStart(time)) / DAY)
  if (diff === 0) return "Today"
  if (diff === 1) return "Yesterday"
  if (diff === -1) return "Tomorrow"
  return DATE.format(time)
}

/** A clock time in the reader's own format: "7:30 AM". */
export function clockWords(time: number): string {
  return CLOCK.format(time)
}

/** A run's day and clock: "Tomorrow at 7:30 AM". */
export function nextRunWords(at: number, now: number): string {
  return `${dayWords(at, now)} at ${clockWords(at)}`
}

/**
 * What a routine's page says under its bar, in two lines: the next run over how far off it is, or
 * where the routine stands when there is none.
 */
export function statusWords(standing: Standing, now: number): { headline: string; sub: string } {
  const lastRan = standing.lastAt
    ? `Last ran ${formatRelative(standing.lastAt, now)}`
    : "No runs yet"
  if (standing.state === "paused") return { headline: "Paused", sub: lastRan }
  if (standing.state === "running") return { headline: "Running now", sub: lastRan }
  if (!standing.nextAt) return { headline: "Not scheduled", sub: lastRan }
  return { headline: nextRunWords(standing.nextAt, now), sub: formatRelative(standing.nextAt, now) }
}

/** "48s", "3m 32s": how long a run took, to the second. */
export function durationWords(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}
