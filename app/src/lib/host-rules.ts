/**
 * Host rules: what removing a host does to this device's rows and its sync-server record, and how
 * a host address edit moves them. Import-light (the pure host-url rules and type imports only), so
 * a unit test can run it.
 */
import { hostOriginUrl, normalizeWebAddress } from "./host-url.ts"

/** One profile row of a host group: its id and the host link it carries, where it has one. */
export interface HostRowRef {
  id: string
  hostId?: string
}

/** A host and the profile rows it serves on this device. */
export interface HostGroupRef {
  url: string
  bots: readonly HostRowRef[]
}

/** What removing a host writes, supplied so the rule runs without a DOM or database in tests. */
export interface HostRemovalDeps {
  deleteHostBots: (hostId: string) => Promise<void>
  deleteProfile: (id: string) => Promise<void>
  syncNow: () => Promise<unknown>
  readSyncServer: () => { url: string } | null
  writeSyncServer: (record: null) => void
  removeSyncMember: (hostId: string) => Promise<void>
}

/** A row of a host group whose address an edit moves. */
export interface HostAddressRowRef {
  id: string
  baseUrl: string
}

/** A host and the rows whose addresses an edit moves. */
export interface HostAddressGroupRef {
  url: string
  bots: readonly HostAddressRowRef[]
}

/** The stored sync-server record's fields that an address edit carries over. */
export interface SyncServerRef {
  url: string
  key: string
  group: string
}

/** A row of a host group whose API key an edit moves. */
export interface HostKeyRowRef {
  id: string
  apiKey: string
}

/** A host and the rows whose keys an edit moves. */
export interface HostKeyGroupRef {
  bots: readonly HostKeyRowRef[]
}

/** One row's new API key. */
export interface HostKeyChange {
  id: string
  apiKey: string
}

/** What an address edit writes: the new address, each row's new baseUrl and the sync-server record. */
export interface HostAddressRewrite {
  url: string
  rows: { id: string; baseUrl: string }[]
  server: SyncServerRef | null
}

function sameHost(one: string, other: string): boolean {
  const a = normalizeWebAddress(one)
  return Boolean(a && a === normalizeWebAddress(other))
}

/**
 * Rewrites a host group to a new address: every row keeps its id and its `/v1` or
 * `/p/<slug>/v1` path under the new origin, and the sync-server record follows when it names the
 * old host. Returns undefined for an address the app may not call.
 */
export function rewriteHostAddress(
  group: HostAddressGroupRef,
  address: string,
  server: SyncServerRef | null,
): HostAddressRewrite | undefined {
  const url = normalizeWebAddress(address)
  if (!url) return undefined
  const rows = group.bots.map((bot) => {
    const base = bot.baseUrl.trim().replace(/\/+$/, "")
    const path = base.slice(hostOriginUrl(base).length)
    return { id: bot.id, baseUrl: `${url}${path}` }
  })
  const moved =
    server && sameHost(server.url, group.url) && url !== normalizeWebAddress(server.url)
      ? { ...server, url }
      : server
  return { url, rows, server: moved }
}

/**
 * Which rows of a host group a typed API key rewrites: rows holding the host's representative key
 * move to the new key, while rows with another key keep theirs. With no representative key every
 * row takes the new key; a blank new key changes nothing.
 */
export function modifyHostKey(
  group: HostKeyGroupRef,
  key: string,
  representativeKey: string,
): HostKeyChange[] {
  const next = key.trim()
  if (!next) return []
  const representative = representativeKey.trim()
  return group.bots
    .filter((bot) => !representative || bot.apiKey.trim() === representative)
    .map((bot) => ({ id: bot.id, apiKey: next }))
}

/** Old base URLs no remaining profile row uses, so their cached answers and media can be forgotten. */
export function orphanHostAddresses(
  oldBaseUrls: readonly string[],
  remainingBaseUrls: readonly string[],
): string[] {
  const remaining = new Set(remainingBaseUrls.map((url) => url.trim()))
  return [...new Set(oldBaseUrls.map((url) => url.trim()))].filter(
    (url) => Boolean(url) && !remaining.has(url),
  )
}

/**
 * Removes a host from this device: every row of its group, with tombstones, synced to the sync
 * server's bots document while the record is still held, then the record itself when it names the
 * host. A member host's record leaves the sync server best effort. Hermes profiles on the host stay.
 */
export async function removeHost(group: HostGroupRef, deps: HostRemovalDeps): Promise<void> {
  const hostIds = new Set(
    group.bots.map((bot) => bot.hostId?.trim()).filter((id): id is string => Boolean(id)),
  )
  for (const hostId of hostIds) await deps.deleteHostBots(hostId)
  for (const bot of group.bots) {
    if (!bot.hostId?.trim()) await deps.deleteProfile(bot.id)
  }
  await deps.syncNow()
  const server = deps.readSyncServer()
  if (server && sameHost(server.url, group.url)) {
    deps.writeSyncServer(null)
    return
  }
  if (!server) return
  for (const hostId of hostIds) {
    try {
      await deps.removeSyncMember(hostId)
    } catch {
      // The bots document is the authority; a stale member row must not stop the removal.
    }
  }
}
