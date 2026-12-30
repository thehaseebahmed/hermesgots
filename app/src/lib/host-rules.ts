/**
 * Host rules: what removing a host does to this device's rows and its sync-server record.
 * Import-light (the pure host-url rule and type imports only), so a unit test can run it.
 */
import { normalizeWebAddress } from "./host-url.ts"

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
}

function sameHost(one: string, other: string): boolean {
  const a = normalizeWebAddress(one)
  return Boolean(a && a === normalizeWebAddress(other))
}

/**
 * Removes a host from this device: every row of its group, with tombstones, synced to the sync
 * server's bots document while the record is still held, then the record itself when it names the
 * host. Hermes profiles on the host stay.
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
  if (server && sameHost(server.url, group.url)) deps.writeSyncServer(null)
}
