/**
 * The profile's words for times and refusals: when a file changed, when a visit was, and why a step
 * didn't go through. It imports only `format.ts`, which imports nothing, so a unit test reads it.
 */

import { dateWords, timeWords } from "./format.ts"

/** A file as the tile reads it: when it last changed, in milliseconds as the host sends it, or never. */
interface Written {
  modified: number | null
}

/** A file tile's line: never written, or the day it changed. */
export function editedWhen(file: Written | undefined, now = Date.now()) {
  if (!file?.modified) return "Not written yet"
  const at = file.modified
  const day = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
  const days = Math.round((day(now) - day(at)) / 86_400_000)
  if (days <= 0) return "Edited today"
  if (days === 1) return "Edited yesterday"
  if (days < 7) return `Edited ${days} days ago`
  return `Edited ${dateWords(at, undefined, { day: "numeric", month: "short" })}`
}

/**
 * The file tiles a profile draws, in its order. A Gots CLI host (it names its runtime) keeps Claude
 * Code's CLAUDE.md files as User and Memory and has no Soul, so its profile never draws one; a file a
 * Hermes host hasn't sent still draws, as never written.
 */
export function tileIds<T extends string>(order: readonly T[], runtime: string | undefined): T[] {
  return runtime ? order.filter((id) => id !== "soul") : [...order]
}

/** A visit's time: today's and yesterday's by the clock, older ones by the day. */
export function whenText(at: number, now = Date.now()) {
  const day = (ms: number) => new Date(ms).setHours(0, 0, 0, 0)
  const days = Math.round((day(now) - day(at)) / 86_400_000)
  const time = timeWords(at, undefined, { hour: "numeric", minute: "2-digit" })
  if (days <= 0) return `Today, ${time}`
  if (days === 1) return `Yesterday, ${time}`
  return dateWords(at, undefined, { day: "numeric", month: "short" })
}

/** Says why a step didn't go through, in the host's own words where it has some. */
export function words(error: unknown, fallback: string) {
  const said = error instanceof Error ? error.message.trim() : ""
  return said || fallback
}
