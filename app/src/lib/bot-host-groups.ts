/**
 * Bots under the hosts that serve them, for a settings list that draws one card per host: the hosts
 * A–Z and each host's bots by name. Import-free (host-url and compare are too), so a unit test runs
 * the order rule without a DOM or database.
 */
import { byName } from "./compare.ts"
import { hostLabel } from "./host-url.ts"

export interface BotHostGroup<T> {
  host: string
  bots: T[]
}

/** `bots` grouped by `hostLabel(baseUrl)`, hosts A–Z and each host's bots A–Z by name. */
export function botHostGroups<T extends { name: string; baseUrl: string }>(
  bots: readonly T[],
): BotHostGroup<T>[] {
  const groups = new Map<string, T[]>()
  const sorted = [...bots].sort((one, other) => {
    const host = byName(hostLabel(one.baseUrl), hostLabel(other.baseUrl))
    return host || byName(one.name, other.name)
  })
  for (const bot of sorted) {
    const host = hostLabel(bot.baseUrl)
    const held = groups.get(host)
    if (held) held.push(bot)
    else groups.set(host, [bot])
  }
  return [...groups.entries()].map(([host, held]) => ({ host, bots: held }))
}
