import type { HermesConfig } from "@/lib/hermes"

/** One server and key: bots that share both share a stream, a cache entry and a poll. */
export const connectionKey = (server: { baseUrl: string; apiKey: string }) =>
  `${server.baseUrl.trim().replace(/\/+$/, "")}\n${server.apiKey}`

/**
 * The Host a bot answers at: the origin of its base URL, whatever key or path reaches it by.
 * `connectionKey` folds the key and the path in, which is what a shared stream and cache want; a
 * room's roster is one gateway's profiles (ADR 0115), so this is the identity it is held to. A base
 * URL that doesn't parse is its own trimmed self.
 */
export const hostKey = (server: { baseUrl: string }) => {
  const baseUrl = server.baseUrl.trim()
  try {
    return new URL(baseUrl).origin
  } catch {
    return baseUrl
  }
}

/**
 * The bots whose lists are read once each: two bots on one server and profile share one list, so the
 * first of them keeps it. Every screen that merges a list across bots reads this, not the raw list.
 *
 * Synchronous, since the dedupe reads only what it was handed: a caller that goes on to read a host
 * awaits its own read, and one that awaited this awaits a value, which is harmless.
 */
export const hostTargets = <T extends { baseUrl: string; apiKey?: string }>(profiles: T[]) => {
  const seen = new Set<string>()
  return profiles.filter((profile) => {
    const key = connectionKey({ baseUrl: profile.baseUrl, apiKey: profile.apiKey ?? "" })
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Whether a bot can be called at all: a server to call and a key to call it with. */
export const hasServer = (profile?: { baseUrl: string; apiKey: string } | null) =>
  Boolean(profile?.apiKey && profile?.baseUrl.trim())

/** A bot's server as its client takes it (and its calls, polls and caches are keyed by it): the URL
 * and key to call it with, empty while there is no bot. */
export const serverConfig = (
  profile?: { baseUrl: string; apiKey: string } | null,
): HermesConfig => ({ baseUrl: profile?.baseUrl ?? "", apiKey: profile?.apiKey ?? "" })
