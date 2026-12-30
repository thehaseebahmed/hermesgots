/**
 * BenchLM's overall scores, as this build ships them (`rankings-data.ts`, a copy of today's app's
 * file that the weekly BenchLM job refreshes in both apps). A score costs no fetch and no key.
 */
import { scoreFor, scoreMapOf } from "./model-match.ts"
import { RANKINGS } from "./rankings-data.ts"
import { dateWords } from "./format.ts"

const SCORES = scoreMapOf(RANKINGS.items)

/** The model's BenchLM overall score, rounded as the picker draws it, or undefined if unranked. */
export function benchScore(model: string | undefined): number | undefined {
  if (!model) return undefined
  const score = scoreFor(SCORES, model)
  return score === undefined ? undefined : Math.round(score)
}

/** BenchLM's own date for the shipped scores, as the picker's foot says it: "13 Nov 2026". */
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
