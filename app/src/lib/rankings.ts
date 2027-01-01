/**
 * The LLMBenchmark Index scores bundled with this build. Looking up a score needs no network.
 */
import { scoreFor, scoreMapOf } from "./model-match.ts"
import { RANKINGS } from "./rankings-data.ts"
import { dateWords } from "./format.ts"

const SCORES = scoreMapOf(RANKINGS.items)

/** The model's overall score, rounded as the picker draws it, or undefined if unranked. */
export function benchScore(model: string | undefined): number | undefined {
  if (!model) return undefined
  const score = scoreFor(SCORES, model)
  return score === undefined ? undefined : Math.round(score)
}

/** The source date for the shipped scores, as the picker's foot says it: "13 Nov 2026". */
export function rankedOn(): string | undefined {
  const at = RANKINGS.dataAsOf
  if (!at || !/^\d{4}-\d{2}-\d{2}/.test(at)) return undefined
  const date = new Date(`${at.slice(0, 10)}T00:00:00Z`)
  return dateWords(date, "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })
}
