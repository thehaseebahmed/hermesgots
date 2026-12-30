/** A linked host's Sync now (ADR 0248). */
import { syncHostLink } from "@/lib/hermes"
import { multiplexedProfile } from "@/lib/host-url"
import type { HostGroup } from "@/lib/host-peers-pure"
import { deleteProfile, getActiveProfile, setActiveProfile, type Profile } from "@/lib/db"
import { removeHost, syncRegistry } from "@/lib/registry"

export const SYNC_REREADS_MS = [3000, 5000] as const

/** The bot whose connection asks the host: its launch profile where this device holds it. */
export function hostContact(group: HostGroup<Profile>): Profile | undefined {
  const keyed = group.bots.filter((bot) => bot.apiKey)
  return keyed.find((bot) => !multiplexedProfile(bot.baseUrl)) ?? keyed[0]
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", done)
      resolve()
    }, ms)
    signal.addEventListener("abort", done, { once: true })
  })

/** Answers whether the host took the ask; one that can't be asked is read from the registry once. */
export async function syncHostNow(
  group: HostGroup<Profile>,
  signal: AbortSignal,
): Promise<boolean> {
  const contact = group.linked ? hostContact(group) : undefined
  let asked = false
  if (contact) {
    try {
      asked = await syncHostLink(contact)
    } catch {
      // Away, or a plugin without the route: the registry still holds what the host last published.
    }
  }
  if (!asked) {
    await syncRegistry()
    return false
  }
  // The ask answers before the pass starts, so a read now would see nothing the host has published.
  for (const ms of SYNC_REREADS_MS) {
    await wait(ms, signal)
    if (signal.aborted) break
    await syncRegistry()
  }
  return true
}

/**
 * Deletes a host: it unlinks, and its bots leave this device (ADR 0258). A linked host is deleted at
 * the registry, so every device drops it; a host whose bots were added by hand has nothing to tell
 * and only this device to leave. Nothing on the server is destroyed — a Hermes profile is deleted on
 * its own bot's page — which is what the question that opens this says.
 *
 * A refused registry deletes nothing here: the throw is the caller's, and its confirmation keeps it
 * on screen. The bot the composer was on may be one of those taken, so the device picks again.
 */
export async function deleteHost(group: HostGroup<Profile>): Promise<void> {
  const hostId = group.bots.find((bot) => bot.hostId?.trim())?.hostId?.trim()
  if (hostId) await removeHost(hostId)
  else for (const bot of group.bots) await deleteProfile(bot.id, { last: true })
  const next = await getActiveProfile()
  if (next) await setActiveProfile(next.id)
}
