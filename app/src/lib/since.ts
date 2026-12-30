/**
 * How long ago a message was written, as the row beneath it says it: `now`, `5m ago`, `3h ago`,
 * `20d ago`. One letter of unit, because the row is a quiet line beside a symbol and not a sentence.
 *
 * Import-free, so `scripts/test-since.mjs` runs it as a pure rule.
 */

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const UNITS = [
  { duration: DAY, short: "d", full: "day" },
  { duration: HOUR, short: "h", full: "hour" },
  { duration: MINUTE, short: "m", full: "minute" },
] as const

/** Single cutoff table for both visual and spoken ages. */
function ageOf(at: number, now: number) {
  const ms = Math.max(0, now - at)
  const unit = UNITS.find(({ duration }) => ms >= duration)
  return unit ? { unit, amount: Math.floor(ms / unit.duration) } : undefined
}

function compact(age: ReturnType<typeof ageOf>): string {
  return age ? `${age.amount}${age.unit.short} ago` : "now"
}

/**
 * A message's age in the app's compact words. A moment in the future — a phone whose clock runs
 * ahead of the host's, a transcript row stamped a second after it was read — reads `now` rather than
 * a negative age.
 */
export function sinceWords(at: number, now: number): string {
  return compact(ageOf(at, now))
}

/** The same age in compact display words and full words for accessible descriptions. */
export function sinceAgeWords(at: number, now: number): { short: string; full: string } {
  const age = ageOf(at, now)
  return {
    short: compact(age),
    full: age ? `${age.amount} ${age.unit.full}${age.amount === 1 ? "" : "s"} ago` : "just now",
  }
}
