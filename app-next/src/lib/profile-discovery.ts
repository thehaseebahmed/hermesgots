/**
 * The profiles a linked host serves, turned into this device's bot rows.
 *
 * A host link saves one bot, its default profile. The host itself knows the rest, so a sync pass
 * asks every linked host that advertises `profiles_list` and adds the bots this device lacks. A
 * profile renamed on the host keeps its row: Hermes records the names it held, and the row's id
 * stays as it was so its chats, face and settings keep pointing at the same bot.
 *
 * The address comes from the host this device dialled, not from the host's own `base_url`: a host in
 * a container reports the container's name, which no phone can reach. Profiles can share an API key,
 * so a key is only a fallback beside the address and the names Hermes recorded.
 */
import { db, rekeyProfile, saveLocalProfile, updateProfile, type Profile } from "@/lib/db"
import { isDefaultProfile } from "@/lib/hermes"
import { defaultBotName, hostBotId } from "@/lib/link-host"
import { hostOriginUrl, profileSlugOf, serverRoot } from "@/lib/host-url"
import { pluginCall, pluginInfo, type HostConnection } from "@/lib/plugin-info"

/** The feature the host advertises when it can list the profiles it serves. */
export const PROFILES_LIST_FEATURE = "profiles_list"

/** One row of a host's answer. */
interface ListedProfile {
  name: string
  displayName: string
  runtime?: "claude" | "codex"
  apiKey: string
  previousNames: string[]
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function listed(value: unknown): ListedProfile[] {
  const rows = Array.isArray(value) ? value : []
  const profiles: ListedProfile[] = []
  for (const row of rows) {
    if (!row || typeof row !== "object") continue
    const held = row as Record<string, unknown>
    const name = text(held.name)
    const apiKey = text(held.api_key)
    if (!name || !apiKey) continue
    const runtime = held.runtime === "claude" || held.runtime === "codex" ? held.runtime : undefined
    profiles.push({
      name,
      displayName: text(held.display_name),
      ...(runtime ? { runtime } : {}),
      apiKey,
      previousNames: Array.isArray(held.previous_names)
        ? held.previous_names.map(text).filter(Boolean)
        : [],
    })
  }
  return profiles
}

function botName(one: ListedProfile): string {
  if (one.displayName) return one.displayName
  return one.name.toLowerCase() === "default" ? defaultBotName(one.runtime) : one.name
}

/** A profile's API base on the host this device dialled. */
function addressFor(host: string, name: string): string {
  const clean = name.trim()
  return clean.toLowerCase() === "default"
    ? `${host}/v1`
    : `${host}/p/${encodeURIComponent(clean)}/v1`
}

function botRow(one: ListedProfile, host: string, hostId: string | undefined): Profile {
  const base = serverRoot(addressFor(host, one.name))
  const now = Date.now()
  return {
    id: hostBotId(base),
    name: botName(one),
    baseUrl: `${base}/v1`,
    apiKey: one.apiKey,
    model: "hermes-agent",
    botId: "bubble",
    ...(hostId ? { hostId } : {}),
    ...(one.runtime ? { runtime: one.runtime } : {}),
    hermesProfile: one.name,
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * The row a listed profile already is. Its current address names it, then a name Hermes recorded;
 * a key is last, and only where the row's own profile is not another profile in this listing.
 */
function heldRow(
  one: ListedProfile,
  profiles: Profile[],
  host: string,
  claimed: Set<string>,
  listedNames: Set<string>,
): Profile | undefined {
  const onHost = profiles
    .filter((profile) => hostOriginUrl(profile.baseUrl) === host && !claimed.has(profile.id))
    .sort((a, b) => a.createdAt - b.createdAt)
  const name = one.name.toLowerCase()
  const byAddress = onHost.find(
    (profile) => profile.id === hostBotId(serverRoot(addressFor(host, one.name))),
  )
  if (byAddress) return byAddress
  for (const previous of one.previousNames) {
    const old = onHost.find(
      (profile) => profile.id === hostBotId(serverRoot(addressFor(host, previous))),
    )
    if (old) return old
  }
  const keyed = onHost.filter(
    (profile) =>
      profile.apiKey === one.apiKey &&
      (profileSlugOf(profile).toLowerCase() === name ||
        !listedNames.has(profileSlugOf(profile).toLowerCase())),
  )
  return keyed.length === 1 ? keyed[0] : undefined
}

/** Writes one listed profile onto this device. Answers whether it wrote anything. */
async function apply(
  one: ListedProfile,
  host: string,
  hostId: string | undefined,
  claimed: Set<string>,
  listedNames: Set<string>,
): Promise<boolean> {
  const profiles = await db.profiles.toArray()
  const held = heldRow(one, profiles, host, claimed, listedNames)
  const base = serverRoot(addressFor(host, one.name))
  if (held) {
    claimed.add(held.id)
    const changes: Partial<Profile> = {}
    if (held.name !== botName(one)) changes.name = botName(one)
    if (held.baseUrl !== `${base}/v1`) changes.baseUrl = `${base}/v1`
    if (held.apiKey !== one.apiKey) changes.apiKey = one.apiKey
    if (held.hermesProfile !== one.name) changes.hermesProfile = one.name
    if (one.runtime && held.runtime !== one.runtime) changes.runtime = one.runtime
    if (!Object.keys(changes).length) return false
    await updateProfile(held.id, changes)
    return true
  }
  const row = botRow(one, host, hostId)
  if (await db.tombstones.get(`bot:${row.id}`)) return false
  await saveLocalProfile(row)
  claimed.add(row.id)
  return true
}

/**
 * An older discovery matched rows by API key first. Where profiles shared a key, a named profile
 * overwrote the host's default row and kept its id. Put that row back at its own address before
 * listing, carrying its chats and other local records with it.
 */
async function repairRootRows(): Promise<boolean> {
  let wrote = false
  for (const profile of await db.profiles.toArray()) {
    const host = hostOriginUrl(profile.baseUrl)
    if (!host || profile.id !== hostBotId(host) || isDefaultProfile(profile)) continue
    const target = hostBotId(serverRoot(addressFor(host, profileSlugOf(profile))))
    if (target === profile.id) continue
    if (await rekeyProfile(profile.id, target, addressFor(host, profileSlugOf(profile))))
      wrote = true
  }
  return wrote
}

/**
 * Adds or updates the bots of every linked host that lists its profiles. Answers whether it wrote
 * a row, so the caller can send the bots document once more.
 */
export async function discoverProfiles(): Promise<boolean> {
  let wrote = await repairRootRows()
  const profiles = await db.profiles.toArray()
  const hosts = new Map<string, Profile[]>()
  for (const profile of profiles) {
    if (!profile.baseUrl.trim() || !profile.apiKey.trim()) continue
    const host = hostOriginUrl(profile.baseUrl)
    if (!host) continue
    const rows = hosts.get(host) ?? []
    rows.push(profile)
    hosts.set(host, rows)
  }
  for (const [host, rows] of hosts) {
    const ordered = [
      ...rows.filter((profile) => isDefaultProfile(profile) || profile.id === hostBotId(host)),
      ...rows.filter((profile) => !isDefaultProfile(profile) && profile.id !== hostBotId(host)),
    ]
    // Ask the host root, not a row's `/p/<name>`: only the default profile advertises
    // `profiles_list`, and a named row can still carry the shared default key that reaches it.
    // Try each row's key before giving up, since a row with its own key is refused at the root.
    let connection: HostConnection | undefined
    let rootRuntime: ListedProfile["runtime"]
    for (const candidate of ordered) {
      const probe: HostConnection = { baseUrl: `${host}/v1`, apiKey: candidate.apiKey }
      const info = await pluginInfo(probe).catch(() => undefined)
      if (info?.features.includes(PROFILES_LIST_FEATURE)) {
        connection = probe
        rootRuntime = info.runtime
        break
      }
    }
    if (!connection) continue
    const answer = await pluginCall<{ profiles?: unknown }>(connection, "/profiles").catch(
      () => undefined,
    )
    // A listing that names no runtime still has its default profile's, from the root's own `/info`.
    const served = listed(answer?.profiles).map((one) =>
      !one.runtime && rootRuntime && one.name.toLowerCase() === "default"
        ? { ...one, runtime: rootRuntime }
        : one,
    )
    const listedNames = new Set(served.map((one) => one.name.toLowerCase()))
    const claimed = new Set<string>()
    for (const one of served) {
      if (await apply(one, host, ordered[0]?.hostId, claimed, listedNames)) wrote = true
    }
  }
  return wrote
}
