/**
 * The news a feature's row reports: the items its screen draws, each with the moment it last moved,
 * and the one rule that says whether any of them is past its read point. It is what the sidebar's
 * four news rows ask — Chat, Code, Research and Meetings wear the same mark — while the Routines
 * row's mark is a state rather than news, so a feature's list can grow a row without every caller
 * learning the comparison again.
 *
 * Pure but for the read-point rule it hands to (`session-work.ts`): `newsOf` answers over the records
 * the device already holds and reads no store of its own.
 */

import { hasNews, type ReadPoint } from "./session-work.ts"

/** An item a feature's row counts: its id, and the moment its last activity moved. */
export interface NewsItem {
  id: string
  at: number
}

/**
 * Whether any of a feature's items holds news — its moment later than its read point — which is what
 * the feature's row wears. One rule for the four rows, so they cannot disagree about what news is.
 * The read point is asked by item id (`read-point.ts`), so a row clears from either fact behind it.
 */
export function newsOf(items: readonly NewsItem[], readPoint: ReadPoint): boolean {
  return items.some((item) => hasNews(item.at, readPoint(item.id)))
}
