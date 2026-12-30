/**
 * The `bots` document: every bot's synced fields, merged last-write-wins with the host's copy.
 * A pulled row carries its host's address and key, so a new device recovers every linked host.
 */
import type { DocTransport } from "./doc-transport.ts"
import type { Profile } from "./db.ts"
import type { Doc, Entry } from "./merge.ts"
import { plaintextCodec, syncDocument } from "./sync-engine.ts"

/**
 * What each device keeps for itself and never writes into the `bots` document: the host's copies
 * of what it looked up and this device's own flags.
 */
export const LOCAL_BOT_FIELDS = [
  "disabled",
  "seenAt",
  "pluginVersion",
  "hermesProfile",
  "contextWindow",
  "contextModel",
  "imageInput",
] as const

export type BotValue = Record<string, unknown>

/** A bot removed here, kept until the `bots` document carries the removal. */
export interface BotTombstone {
  id: `bot:${string}`
  profileId: string
  deletedAt: number
}

/** The local bot rows and tombstones the sync pass reads and applies. */
export interface BotStore {
  profiles(): Promise<Profile[]>
  botTombstones(): Promise<BotTombstone[]>
  getProfile(id: string): Promise<Profile | undefined>
  /** Writes a pulled bot row and clears its tombstone. */
  saveProfile(profile: Profile, previous: Profile | undefined): Promise<void>
  /** Removes a bot another device deleted. */
  removeProfile(id: string): Promise<void>
  forgetTombstone(id: `bot:${string}`): Promise<void>
  /** Applies a pull in one pass, with previous rows from the profiles already loaded. */
  applyPull?(
    pull: [string, Entry<BotValue>][],
    previous: Map<string, Profile>,
  ): Promise<void>
  /** Clears the tombstones whose removal the merged document now carries. */
  forgetTombstones?(ids: `bot:${string}`[]): Promise<void>
}

/** The synced part of a bot: everything but its id, its clock and this device's own fields. */
export function botValue(profile: Profile): BotValue {
  const { id: _id, updatedAt: _updatedAt, ...value } = profile as Record<string, unknown>
  for (const field of LOCAL_BOT_FIELDS) delete value[field]
  return value
}

/** A pulled record laid over this device's row: its own fields stay, everything else is the record's. */
export function botRow(id: string, entry: Entry<BotValue>, current: Profile | undefined): Profile {
  const local = Object.fromEntries(
    LOCAL_BOT_FIELDS.filter((f) => current?.[f] !== undefined).map((f) => [f, current?.[f]]),
  )
  return { ...entry.value, ...local, id, updatedAt: entry.at } as Profile
}

/**
 * The row a host link just built, laid over the one this device holds for the same bot — pulled
 * from the sync host's document a moment earlier when the bot was set up on another device. The
 * connection is the link's; the name, coin face, vocabulary and other synced choices stay, so
 * linking a host on a new device never resets a bot the user had already set up.
 */
export function mergeLinkedBot(fresh: Profile, held: Profile | undefined): Profile {
  if (!held) return fresh
  const { createdAt: freshCreatedAt, ...linked } = fresh
  const local = Object.fromEntries(
    LOCAL_BOT_FIELDS.filter((f) => held[f] !== undefined).map((f) => [f, held[f]]),
  )
  return {
    ...held,
    ...linked,
    name: held.name || fresh.name,
    createdAt: held.createdAt ?? freshCreatedAt,
    ...local,
    updatedAt: Date.now(),
  } as Profile
}

function localBotDoc(profiles: Profile[], tombstones: BotTombstone[]): Doc<BotValue> {
  const doc: Doc<BotValue> = {}
  for (const profile of profiles) {
    doc[profile.id] = { at: profile.updatedAt, value: botValue(profile) }
  }
  for (const tombstone of tombstones) {
    doc[tombstone.profileId] = { at: tombstone.deletedAt, deleted: true }
  }
  return doc
}

function carriesRemoval(tombstone: BotTombstone, merged: Doc<BotValue>): boolean {
  return merged[tombstone.profileId]?.at === tombstone.deletedAt
}

/** Syncs the `bots` document: merges this device's rows with the host's and applies the pull. */
export function botsSync(store: BotStore): (transport: DocTransport) => Promise<void> {
  return async (transport) => {
    let seenProfiles: Profile[] = []
    let seenTombstones: BotTombstone[] = []
    const merged = await syncDocument<BotValue>(
      transport,
      plaintextCodec,
      "bots",
      async () => {
        ;[seenProfiles, seenTombstones] = await Promise.all([
          store.profiles(),
          store.botTombstones(),
        ])
        return localBotDoc(seenProfiles, seenTombstones)
      },
      async (pull) => {
        const previous = new Map(seenProfiles.map((profile) => [profile.id, profile]))
        if (store.applyPull) {
          await store.applyPull(pull, previous)
          return
        }
        for (const [id, entry] of pull) {
          if (entry.deleted) {
            if (previous.has(id)) await store.removeProfile(id)
          } else if (entry.value) {
            const before = previous.get(id)
            await store.saveProfile(botRow(id, entry, before), before)
          }
        }
      },
    )
    const settled = seenTombstones
      .filter((tombstone) => carriesRemoval(tombstone, merged))
      .map((tombstone) => tombstone.id)
    if (!settled.length) return
    if (store.forgetTombstones) await store.forgetTombstones(settled)
    else for (const id of settled) await store.forgetTombstone(id)
  }
}
