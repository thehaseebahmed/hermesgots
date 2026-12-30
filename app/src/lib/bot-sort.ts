/**
 * The sidebar's bot order, as one pure rule: the keys a bot is ranked by, and the order they give.
 * Kept apart from `threads.ts` — which composes the summaries from live queries — so a screen that
 * has already composed its own rows, and a unit test, can order them without React or a store.
 *
 * `db.ts` is read for a type only, and a type is erased, so `node --experimental-strip-types` loads
 * this file with no database behind it.
 */
import type { BotSort } from "./db.ts"
import { byName } from "./compare.ts"
import { withDir, type Sort, type SortKey } from "./sort.ts"

/** The keys the sidebar's bots rank by, each with the way it reads best (ADR 0091). */
export const BOT_SORTS: readonly SortKey<BotSort>[] = [
  { key: "recent", label: "Recent", dir: "desc" },
  { key: "waiting", label: "Waiting", dir: "desc" },
  { key: "name", label: "Name", dir: "asc" },
  { key: "added", label: "Added", dir: "asc" },
]

/** What the order reads of a bot: enough for a screen that has already composed the rows it ranks. */
export interface BotRank {
  label: string
  waiting: number
  bot: { createdAt: number }
  latest?: { updatedAt: number }
}

const active = (summary: BotRank) => summary.latest?.updatedAt ?? -Infinity
const byRecent = (a: BotRank, b: BotRank) => active(a) - active(b)
const byAdded = (a: BotRank, b: BotRank) => a.bot.createdAt - b.bot.createdAt
const byBotName = (a: BotRank, b: BotRank) => byName(a.label, b.label)

/**
 * `recent`: the newest chat first, bots without one last. `waiting`: the most chats waiting on the
 * user first, then recent. `name`: A to Z. `added`: the order the bots were linked in. The arrow
 * turns the result round, and each key keeps its own tie-break, which the arrow turns with it.
 *
 * Generic over the row so a screen that ranks bots it composed itself — Home's agents, from the one
 * rows read it already makes — is ordered by this rule rather than a second copy of it.
 */
export function sortBots<T extends BotRank>(bots: T[], sort: Sort<BotSort>): T[] {
  const rank = (a: T, b: T) => {
    if (sort.key === "recent") return byRecent(a, b) || byBotName(a, b)
    if (sort.key === "waiting") return a.waiting - b.waiting || byRecent(a, b) || byBotName(a, b)
    if (sort.key === "name") return byBotName(a, b)
    return byAdded(a, b)
  }
  return [...bots].sort((a, b) => withDir(rank(a, b), sort.dir))
}
