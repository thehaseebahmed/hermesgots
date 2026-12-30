/**
 * Pure host-deduplication and URL-normalization helpers for the Hermes peer mesh.
 * Import-free (except pure siblings) so `node --test` can unit-test them directly.
 */
import { hostOf } from "./bot-name.ts"
import { byName } from "./compare.ts"
import { plural } from "./tools.ts"
import type { Profile } from "./db.ts"
import type { HermesConfig } from "./hermes.ts"
import { multiplexedProfile, serverRoot } from "./host-url.ts"

export type HostProfileInput = Pick<Profile, "baseUrl" | "apiKey" | "name" | "disabled" | "hostId">

export interface LinkedHost {
  /** `HostGroup.key` of this host. */
  id: string
  /** Peer slug registered on other hosts (lowercase `[a-z0-9._-]`). */
  slug: string
  /** Human-friendly host label (hostname or primary bot name). */
  label: string
  /** Root gateway URL (`https://host:port`, without `/p/<profile>`, `/v1`, query or fragment). */
  url: string
  /** Representative API server connection used to configure this host's `bot_peers`. */
  config: HermesConfig
}

/** What a bot's host is read from. */
export type HostBot = Pick<Profile, "id" | "baseUrl" | "hostId">

/**
 * The key of the host each bot answers at, by bot id: its registry `hostId`, else its address's
 * `host[:port]` as a list reads it (`bot-name.ts`), so a hand-typed `hermes.local:8642` has a host
 * too. A hand-added bot at the address of a linked one joins that host rather than making a second.
 * Empty for a bot with neither, which belongs to no host.
 */
export function hostKeys(bots: readonly HostBot[]): Map<string, string> {
  const addressOf = (bot: HostBot) => hostOf(bot.baseUrl).toLowerCase()
  const linked = new Map<string, string>()
  for (const bot of bots) {
    const id = bot.hostId?.trim()
    if (id && addressOf(bot) && !linked.has(addressOf(bot))) linked.set(addressOf(bot), id)
  }
  return new Map(
    bots.map((bot) => {
      const address = addressOf(bot)
      return [bot.id, bot.hostId?.trim() || (address && (linked.get(address) ?? address)) || ""]
    }),
  )
}

/** Root gateway URL for a bot's host (strips `/p/<profile>`, `/v1`, query and fragment). */
export function hostOriginUrl(baseUrl: string): string {
  const root = serverRoot(baseUrl)
  const profile = multiplexedProfile(baseUrl)
  if (!profile) return root
  return root.slice(0, -`/p/${profile}`.length).replace(/\/+$/, "")
}

export function slugifyPeer(raw: string, maxLen = 48): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[^a-z0-9]+|-+$/g, "")
      .slice(0, maxLen) || "host"
  )
}

function hostLabelOf(url: string, fallback: string): string {
  try {
    const parsed = new URL(url)
    return parsed.hostname || fallback
  } catch {
    return fallback
  }
}

/** A hand-added host's key: its `host[:port]`, which reads in an address where a URL would not. */
function hostKeyOf(root: string): string {
  try {
    return new URL(root).host.toLowerCase() || root.toLowerCase()
  } catch {
    return root.toLowerCase()
  }
}

/** One physical Hermes host and the bots this device holds on it. */
export interface HostGroup<P extends HostProfileInput = HostProfileInput> {
  /**
   * The host's identity: the registry's `hostId`, or `host[:port]` for bots added by hand. It is the
   * address segment of the host's Settings page and the id of its mesh entry, one string for both.
   */
  key: string
  /** The host's name: its address's hostname. */
  label: string
  /** Root gateway URL, without `/p/<profile>`, `/v1`, query or fragment. */
  url: string
  /** Whether the host linked itself (its bots carry a `hostId`), so Sync now has a plugin to ask. */
  linked: boolean
  bots: P[]
}

/**
 * The one grouping of bots into hosts. A bot with no address belongs to no host; a disabled bot
 * stands in its host only where `includeDisabled` (a host's page is where one is switched back on,
 * while the mesh joins only hosts with a bot on). Ordered by name.
 */
export function groupByHost<P extends HostProfileInput>(
  profiles: readonly P[],
  { includeDisabled }: { includeDisabled: boolean },
): HostGroup<P>[] {
  const byKey = new Map<string, HostGroup<P>>()
  for (const profile of profiles) {
    if ((profile.disabled && !includeDisabled) || !profile.baseUrl.trim()) continue
    const root = hostOriginUrl(profile.baseUrl)
    if (!root) continue
    const hostId = profile.hostId?.trim()
    const key = hostId || hostKeyOf(root)
    const group = byKey.get(key)
    if (group) {
      group.bots.push(profile)
      continue
    }
    byKey.set(key, { key, label: "", url: "", linked: Boolean(hostId), bots: [profile] })
  }
  for (const group of byKey.values()) {
    group.bots.sort((a, b) => byName(a.name, b.name))
    // The launch profile (no `/p/<profile>`) speaks for the host where this device holds it.
    const primary = group.bots.find((p) => !multiplexedProfile(p.baseUrl)) ?? group.bots[0]
    group.url = hostOriginUrl(primary.baseUrl)
    group.label = hostLabelOf(group.url, primary.name || group.key)
  }
  return [...byKey.values()].sort((a, b) => byName(a.label, b.label))
}

export function hostGroups<P extends HostProfileInput>(profiles: readonly P[]): HostGroup<P>[] {
  return groupByHost(profiles, { includeDisabled: true })
}

/**
 * The mesh's hosts. Disconnecting needs `includeDisabled`: a host switched off after connecting
 * would otherwise keep its peers for good.
 */
export function distinctHosts(
  profiles: readonly HostProfileInput[],
  { includeDisabled = false }: { includeDisabled?: boolean } = {},
): LinkedHost[] {
  const usedSlugs = new Set<string>()
  // Slugs are handed out in key order, so a host's slug does not move when another host joins or leaves.
  return groupByHost(profiles, { includeDisabled })
    .sort((a, b) => byName(a.key, b.key))
    .map((group) => {
      const primary = group.bots.find((p) => !multiplexedProfile(p.baseUrl)) ?? group.bots[0]
      let slug = slugifyPeer(group.label)
      if (usedSlugs.has(slug)) {
        let n = 2
        while (usedSlugs.has(`${slug}-${n}`)) n += 1
        slug = `${slug}-${n}`
      }
      usedSlugs.add(slug)
      return {
        id: group.key,
        slug,
        label: group.label,
        url: group.url,
        config: { baseUrl: primary.baseUrl, apiKey: primary.apiKey },
      }
    })
    .sort((a, b) => byName(a.label, b.label))
}

export function botsLine(bots: readonly { disabled?: boolean }[]): string {
  const on = bots.filter((bot) => !bot.disabled).length
  return on === bots.length ? plural(bots.length, "bot", "bots") : `${on} of ${bots.length} bots on`
}
