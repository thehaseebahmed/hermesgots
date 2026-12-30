/**
 * How Roster orders the bots. At seven or fewer it is one list, the bot you used before first so two
 * bots flip in one move. Above that the list is grouped as the app's bot lists head them today:
 * Recent, then every bot that needs you, then each computer A to Z. A search matches bot names and
 * computer names, so "laptop" lists every bot on that computer.
 */
import { byName as byWord } from "@/lib/compare"
import { needYou, type Bot } from "./bots"

export interface RosterGroup {
  title?: string
  /** The one group drawn in colour: the bots that need you. */
  urgent?: boolean
  bots: Bot[]
}

/** The most bots Roster lists flat, with the computer on each row instead of as a heading. */
export const FLAT_MOST = 7

const byName = (a: Bot, b: Bot) => byWord(a.name, b.name)

/** Every bot in Roster's visible order, including the current one where its name or host sits. */
export function rosterOrder(bots: Bot[], current: string, recent: string[] = []): Bot[] {
  const others = bots.filter((b) => b.id !== current)
  const recentBots = recent
    .filter((id) => id !== current)
    .map((id) => others.find((b) => b.id === id))
    .filter((b): b is Bot => !!b)
  if (bots.length <= FLAT_MOST) {
    const first = recentBots.slice(0, 1)
    return [...first, ...bots.filter((b) => !first.includes(b)).sort(byName)]
  }
  const top = recentBots.slice(0, 3)
  const urgent = needYou(bots, current)
    .filter((b) => !top.includes(b))
    .sort(byName)
  const rest = bots.filter((b) => !top.includes(b) && !urgent.includes(b)).sort(byName)
  const hosts = [...new Set(rest.map((b) => b.host))].sort(byWord)
  return [...top, ...urgent, ...hosts.flatMap((host) => rest.filter((b) => b.host === host))]
}

export function rosterGroups(
  bots: Bot[],
  current: string,
  recent: string[],
  query = "",
): RosterGroup[] {
  const others = bots.filter((b) => b.id !== current)
  const q = query.trim().toLowerCase()
  if (q) {
    const hits = others.filter(
      (b) => b.name.toLowerCase().includes(q) || b.host.toLowerCase().includes(q),
    )
    return hits.length ? [{ bots: hits.sort(byName) }] : []
  }
  const rows = rosterOrder(bots, current, recent).filter((b) => b.id !== current)
  if (bots.length <= FLAT_MOST) return [{ bots: rows }]
  const recentCount = recent
    .filter((id) => id !== current && others.some((b) => b.id === id))
    .slice(0, 3).length
  const top = rows.slice(0, recentCount)
  const restAfterTop = rows.slice(recentCount)
  const urgentIds = new Set(needYou(bots, current).map((b) => b.id))
  const urgent = restAfterTop.filter((b) => urgentIds.has(b.id))
  const rest = restAfterTop.filter((b) => !urgentIds.has(b.id))
  const hosts = [...new Set(rest.map((b) => b.host))].sort(byWord)
  return [
    { title: "Recent", bots: top },
    { title: "Needs you", urgent: true, bots: urgent },
    ...hosts.map((host) => ({
      title: host,
      bots: rest.filter((b) => b.host === host),
    })),
  ].filter((g) => g.bots.length > 0)
}
