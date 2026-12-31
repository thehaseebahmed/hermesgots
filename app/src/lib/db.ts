import Dexie, { type EntityTable, type Table } from "dexie"

import type { Agent } from "@/chat-next/agents"
import type { Queued, Started } from "@/chat-next/api"
import type { Row } from "@/chat-next/fold"
import { removeCanvasWidgetBot, syncCanvasWidgetBot } from "@/lib/canvas-widget-native"
import type { HeldForm } from "@/lib/clarify-form"
import type { LiveTurn, MessageStats, SentSteer, Unsent } from "@/lib/chat-records"
import type { DictationTest, OwnSample, SampleAudio } from "@/lib/dictation-test"
import { agentStart, faceOf, type AgentRuntime, type Face } from "@/lib/face"
import { newFace } from "@/lib/new-face"
import type { RoomEvent } from "@/lib/room-log"
import { mediaKeyPrefix } from "@/lib/media-key"
import type { ReasoningRun } from "@/lib/thinking"
import type { Thinking } from "@/lib/thinking-level"
import type { FailureDetail } from "@/lib/turn-failure"

/**
 * The app's own store. It is named apart from `gots`, which earlier versions of Gots kept on the
 * same origin, and neither reads or migrates the other's rows. The push worker
 * (`public/push-sw.js`) reads `profiles` and `conversations` from it by name, without Dexie, and never
 * creates it: a store that doesn't exist yet, or lacks those tables, reads as nothing.
 */
export const DB_NAME = "gots-next"

/** One small value the app keeps on this device, by key. */
export type Setting = { key: string; value: unknown }

/** One of the models a Hermes host is configured for. */
export interface ModelChoice {
  provider: string
  model: string
}

/**
 * A bot: one Hermes profile on a linked host. Field names match earlier versions of Gots, which
 * merge the same `bots` document: a row is the synced record with this device's own fields
 * beside it, so a field this build doesn't know (another device's, or an older one's) rides along
 * untouched and is written back as it came.
 */
export interface Profile {
  id: string
  name: string
  /** The bot's API base, ending `/v1`. */
  baseUrl: string
  apiKey: string
  model: string
  /** The bot's character in earlier versions of Gots; kept so their devices still draw one. */
  botId: string
  /** The face this app draws; synced. Legacy rows and first-run onboarding may have none. */
  face?: Face
  /** The linked host that registered it. */
  hostId?: string
  /** The agent its host runs it on, where the host says (`/info`, `/profiles`); none is Hermes. */
  runtime?: AgentRuntime
  muted?: boolean
  modelChoice?: ModelChoice
  recentModels?: ModelChoice[]
  vocabulary?: string[]
  hostModel?: ModelChoice
  // This device's own, never synced (`LOCAL_BOT_FIELDS` in `lib/sync-bots.ts`).
  disabled?: boolean
  seenAt?: number
  pluginVersion?: string
  hermesProfile?: string
  contextWindow?: number
  contextModel?: string
  imageInput?: boolean
  createdAt: number
  /** Last change to the synced fields, the clock sync merges on. */
  updatedAt: number
  [field: string]: unknown
}

/**
 * A chat, in the record shape earlier versions of Gots read too. `hermesSessionId` is the id this
 * device minted and sends as the session, so Hermes keeps one session per chat.
 */
export interface Conversation {
  id: string
  profileId: string
  hermesSessionId: string
  title: string
  createdAt: number
  /** When it was last used, the clock a bot's chats are ordered by. */
  updatedAt: number
  /** Last change to anything sync carries, the clock it merges on. */
  changedAt: number
  /**
   * The moment this chat was last read, on this device or any other: the local mark and its host's
   * read status merged forward-only (`read-sync.ts`, ADR 0254). Local only; never in `CHAT_FIELDS`.
   */
  readAt?: number
  /** How hard the bot thinks about this chat's messages; unset is the bot's own level. */
  thinking?: Thinking
  [field: string]: unknown
}

/** This device's copy of the sync key and of the inbox's private key, neither extractable. */
export interface VaultKey {
  id: "key" | "inbox"
  userId: string
  key: CryptoKey
  keyId?: string
}

/** A bot removed here, kept until the `bots` document carries the removal. */
export interface Tombstone {
  id: `bot:${string}` | `chat:${string}`
  profileId: string
  deletedAt: number
}

/**
 * A meeting being recorded, kept as it records so a page closed mid-meeting loses only the last
 * seconds; it goes once its host has the file or it's discarded. The sound is in `meetingChunks`, a
 * row a chunk, so each write adds one chunk instead of rewriting them all.
 */
export interface MeetingRecording {
  id: string
  profileId: string
  projectId?: string
  type: string
  ms: number
  startedAt: number
  /** When it was last written. */
  at: number
}

/**
 * A link to a shared research mission. The key rides in `link`'s fragment and the token takes the
 * share down, and neither exists anywhere but here (`lib/research-share.ts`).
 */
export interface MissionShare {
  id: string
  missionId: string
  profileId: string
  title: string
  link: string
  deleteToken: string
  /** The lifetime it was made with. */
  days: number
  createdAt: number
  expiresAt: number
}

/** One few-second piece of a recording's sound, in the order it was heard. */
export interface MeetingChunk {
  recordingId: string
  index: number
  blob: Blob
}

/**
 * A picture this device has painted, kept so a returning screen draws it without the host: its
 * bytes, what they are, how many they are and when it was drawn.
 */
export interface MediaCacheRow {
  key: string
  blob: Blob
  type: string
  size: number
  at: number
}

/**
 * A host's answer, kept on the device so its screen opens with the host away (ADR 0292). One row an
 * answer, named by the bot's address, the kind of read and the item's own id, so a list of meetings
 * is one row per page of it and a single meeting is its own. `at` is when the host answered and
 * `usedAt` the clock the budget drops by, since an answer read again is worth more than one that
 * merely arrived beside it.
 */
export interface HostAnswer {
  key: string
  /** The bot's address: what a removed bot or host deletes by. */
  host: string
  kind: string
  item: string
  /** The answer as the host gave it, read back into the shape the caller asked for. */
  body: unknown
  /** What the row costs the budget, in bytes. */
  size: number
  at: number
  usedAt: number
}

/**
 * One row of a chat's transcript as the device keeps it (ADR 0292): the live rows the host read, or
 * the compaction archive. `pos` is the row's place in its read, which holds it while older pages
 * land above the rows already kept.
 */
export interface SessionRow {
  session: string
  set: "live" | "archive"
  id: number
  pos: number
  row: Row
}

/** Where a bot with no Main yet keeps its unsent messages: a key no host's session has. */
export const mainlessKey = (profileId: string) => `no-main:${profileId}`

/** What of a chat this device keeps beside its rows: what the page drew that the host did not. */
export interface SessionState {
  session: string
  agents?: Agent[]
  archived?: boolean
  /** The kept archive is this device's own rows: the host's is still to be read. */
  standIn?: boolean
  partial?: boolean
  live?: LiveTurn
  stats?: Record<string, MessageStats>
  thinking?: Record<string, ReasoningRun[]>
  /** An older build's failure map: one row's plain words per entry. */
  failures?: Record<string, string>
  /** This build's failure map: each row's words and the typed provider failure fields beside them. */
  failureDetails?: Record<string, FailureDetail>
  queue?: { items: Queued[]; paused: boolean }
  unsent?: Unsent[]
  steering?: SentSteer[]
  started?: Started[]
  answers?: Record<string, string>
  clarifyForm?: HeldForm
}

/**
 * One row of a room's log as this device read it (ADR 0116): the row the plugin handed over and the
 * room it belongs to. The Host's sequence is the key's second part, so a read merges by sequence.
 */
export type RoomLogRow = RoomEvent & { roomId: string }

/** How many of a room's rows a device keeps: the page a reader scrolls, not the room's history. */
export const ROOM_LOG_ROWS = 500

export const db = new Dexie(DB_NAME) as Dexie & {
  settings: EntityTable<Setting, "key">
  profiles: EntityTable<Profile, "id">
  conversations: EntityTable<Conversation, "id">
  vault: EntityTable<VaultKey, "id">
  tombstones: EntityTable<Tombstone, "id">
  meetingRecordings: EntityTable<MeetingRecording, "id">
  missionShares: EntityTable<MissionShare, "id">
  meetingChunks: Table<MeetingChunk, [string, number]>
  mediaCache: EntityTable<MediaCacheRow, "key">
  hostAnswers: EntityTable<HostAnswer, "key">
  sessionRows: Table<SessionRow, [string, string, number]>
  sessionStates: EntityTable<SessionState, "session">
  roomLog: Table<RoomLogRow, [string, number]>
  dictationSamples: EntityTable<OwnSample, "id">
  dictationAudio: EntityTable<SampleAudio, "sampleId">
  dictationTests: EntityTable<DictationTest, "id">
}

db.version(1).stores({ settings: "key" })
db.version(2).stores({
  settings: "key",
  profiles: "id, hostId",
  conversations: "id, profileId, hermesSessionId",
  vault: "id",
  tombstones: "id",
})
// A bot's newest chat is the last of its range, read through the index rather than sorted.
db.version(3).stores({
  conversations: "id, profileId, hermesSessionId, [profileId+updatedAt]",
})
db.version(4).stores({ meetingRecordings: "id, profileId" })
db.version(5).stores({ missionShares: "id, missionId, profileId" })
// A recording's sound moves out of its row, a chunk a row.
db.version(6)
  .stores({ meetingChunks: "[recordingId+index], recordingId" })
  .upgrade(async (tx) => {
    const rows = tx.table<MeetingRecording & { chunks?: Blob[] }, string>("meetingRecordings")
    const chunks = tx.table<MeetingChunk, [string, number]>("meetingChunks")
    const all = await rows.toArray()
    await chunks.bulkPut(
      all.flatMap((row) =>
        (row.chunks ?? []).map((blob, index) => ({ recordingId: row.id, index, blob })),
      ),
    )
    await rows.toCollection().modify((row) => {
      delete row.chunks
    })
  })
// What a picture has painted, kept on the device so a returning chat draws it without the host.
db.version(7).stores({ mediaCache: "key, at" })
// Indexed flags for rooms and active pins so reads avoid full-table scans over `conversations`.
db.version(8)
  .stores({
    conversations: "id, profileId, hermesSessionId, [profileId+updatedAt], _isRoom, _pinned",
  })
  .upgrade(async (tx) => {
    await tx
      .table<Conversation, string>("conversations")
      .toCollection()
      .modify((row) => {
        if (row.room) row._isRoom = 1
        else delete row._isRoom
        if (row.pinned && !row.archived) row._pinned = 1
        else delete row._pinned
      })
  })

// A host's answers kept on the device, so a visited screen opens with its host away (ADR 0292).
// Nothing already stored moves: the upgrade is the new table and no more.
db.version(9).stores({ hostAnswers: "key, host, usedAt, [host+kind]" })

// A chat's transcript rows and sidecars, kept so a visited chat opens with its host away (ADR 0292).
// Nothing already stored moves: the upgrade adds the two tables and no more.
db.version(10).stores({
  sessionRows: "[session+set+id], [session+set+pos]",
  sessionStates: "session",
})

// A room's log as this device read it, so a visited room opens with its host away (ADR 0116).
// Nothing already stored moves: the upgrade adds the table and no more.
db.version(11).stores({ roomLog: "[roomId+seq], roomId" })

// Developer's Dictation test: the samples made on this device, their sound and the tests run here.
// Nothing already stored moves: the upgrade adds the three tables and no more.
db.version(12).stores({
  dictationSamples: "id, createdAt",
  dictationAudio: "sampleId",
  dictationTests: "id, createdAt",
})

db.conversations.hook("creating", (_primKey, obj) => {
  if (obj.room) obj._isRoom = 1
  else delete obj._isRoom
  if (obj.pinned && !obj.archived) obj._pinned = 1
  else delete obj._pinned
})

db.conversations.hook("updating", (modifications, _primKey, obj) => {
  const patch = modifications as Partial<Conversation>
  const room = "room" in patch ? patch.room : obj.room
  const pinned = "pinned" in patch ? patch.pinned : obj.pinned
  const archived = "archived" in patch ? patch.archived : obj.archived
  const nextIsRoom = room ? 1 : undefined
  const nextPinned = pinned && !archived ? 1 : undefined
  // Only write flags that changed so unchanged updates don't wake live queries on those indexes.
  const extra: Partial<Conversation> = {}
  if (obj._isRoom !== nextIsRoom) extra._isRoom = nextIsRoom
  if (obj._pinned !== nextPinned) extra._pinned = nextPinned
  return extra
})

/** Drops recordings and their sound together. */
export async function dropRecordings(ids: string[]) {
  await db.transaction("rw", [db.meetingRecordings, db.meetingChunks], async () => {
    await db.meetingChunks.where("recordingId").anyOf(ids).delete()
    await db.meetingRecordings.bulkDelete(ids)
  })
}

/** A recording's sound, in the order it was heard. */
export async function recordingChunks(id: string) {
  const rows = await db.meetingChunks.where("recordingId").equals(id).sortBy("index")
  return rows.map((row) => row.blob)
}

/** Default bot fields, so a record written here still reads in earlier versions of Gots. */
export const DEFAULT_PROFILE = {
  name: "Hermes",
  baseUrl: "http://localhost:8642/v1",
  apiKey: "",
  model: "hermes-agent",
}

/** The default character, for records earlier versions of Gots read. */
export const DEFAULT_BOT_ID = "bubble"

/** First successful bot speech setup, remembered only on this device. */
export const speechSetupKey = (botId: string) => `speech-setup:${botId}`

export async function writeSetting(key: string, value: unknown) {
  await db.settings.put({ key, value })
}

/** Writes one bot row and clears any tombstone left for it on this device. */
export async function saveProfile(profile: Profile) {
  await saveProfiles([profile])
}

/**
 * A locally created, discovered or linked bot reserves its face in the same transaction that
 * inserts the row. This serializes concurrent creations on this device. Existing profiles keep
 * their face (including a legacy fallback); a returning sync record is written by saveProfiles
 * and is never recoloured. First-run linking keeps its first bot unchosen so setup still asks.
 */
export async function saveLocalProfile(profile: Profile, { firstLink = false } = {}) {
  await db.transaction("rw", db.profiles, db.tombstones, db.settings, async () => {
    const profiles = await db.profiles.toArray()
    const previous = profiles.find((one) => one.id === profile.id)
    const onboarding = firstLink && !profiles.length && !(await db.settings.get("setupDone"))?.value
    const face =
      profile.face ??
      previous?.face ??
      (!previous && !onboarding
        ? agentStart(
            newFace(
              profile.id,
              profiles.map((one) => faceOf(one.face, one.id, one.runtime)),
            ),
            profile.runtime,
          )
        : undefined)
    await db.profiles.put({ ...profile, ...(face ? { face } : {}) })
    await db.tombstones.delete(`bot:${profile.id}`)
  })
}

/** Writes pulled bot rows and clears their tombstones in one local transaction. */
export async function saveProfiles(profiles: Profile[]) {
  if (!profiles.length) return
  await db.transaction("rw", db.profiles, db.tombstones, async () => {
    const ids = profiles.map((profile) => `bot:${profile.id}` as `bot:${string}`)
    await db.profiles.bulkPut(profiles)
    await db.tombstones.bulkDelete(ids)
  })
}

/** Changes a bot's synced fields, moving the clock sync merges on. */
export async function updateProfile(id: string, changes: Partial<Profile>) {
  await db.profiles.update(id, { ...changes, updatedAt: Date.now() })
  // A bot's home screen widgets reach its host on their own, so they hear of a new host or key.
  if (changes.baseUrl !== undefined || changes.apiKey !== undefined) {
    const after = await db.profiles.get(id)
    if (after) void syncCanvasWidgetBot(after)
  }
}

/**
 * Moves a bot row to a different id, carrying what this device holds for it. Discovery uses it when
 * an older collision left a named profile sitting on the default profile's root id.
 */
export async function rekeyProfile(from: string, to: string, baseUrl?: string): Promise<boolean> {
  if (from === to) return false
  let moved = false
  await db.transaction(
    "rw",
    [db.profiles, db.conversations, db.tombstones, db.meetingRecordings, db.missionShares],
    async () => {
      const row = await db.profiles.get(from)
      if (!row) return
      const target = await db.profiles.get(to)
      if (target) {
        // The profile already has its own row: keep that row's fields, but move the records the
        // stale root row still holds onto it. Dropping the stale row without moving them would
        // hand its chats to the default row discovery is about to create.
        await db.profiles.delete(from)
      } else {
        await db.profiles.put({
          ...row,
          id: to,
          ...(baseUrl ? { baseUrl } : {}),
          updatedAt: Date.now(),
        })
        await db.profiles.delete(from)
      }
      await db.conversations.where("profileId").equals(from).modify({ profileId: to })
      await db.meetingRecordings.where("profileId").equals(from).modify({ profileId: to })
      await db.missionShares.where("profileId").equals(from).modify({ profileId: to })
      await db.tombstones.delete(`bot:${from}` as `bot:${string}`)
      await db.tombstones.delete(`bot:${to}` as `bot:${string}`)
      moved = true
    },
  )
  if (moved) {
    void removeCanvasWidgetBot(from)
    const after = await db.profiles.get(to)
    if (after) void syncCanvasWidgetBot(after)
  }
  return moved
}

/** Heard once this device's own rows are gone, for what a module keeps beside them in memory: Dexie
 *  clears a table without firing a row's deleting hook, so a count or a map built from it is told. */
const cleared = new Set<() => void>()

/** Registers a listener for this device being forgotten. */
export function onDeviceCleared(listener: () => void) {
  cleared.add(listener)
  return () => {
    cleared.delete(listener)
  }
}

/** Drops what chat-next keeps of sessions: both reads of their rows and their sidecar state. */
export async function forgetSessions(sessions: readonly string[]) {
  for (const session of new Set(sessions)) {
    if (!session) continue
    await db.sessionRows.where("[session+set+id]").between([session], [session, []]).delete()
    await db.sessionStates.delete(session)
  }
}

/**
 * Forgets what hosts answered and the media they painted under base URLs no profile row uses any
 * more, so an address edit cannot show the previous host's cached data under the new address.
 */
export async function forgetHostCaches(addresses: readonly string[]) {
  const unique = [...new Set(addresses.map((address) => address.trim()).filter(Boolean))]
  if (!unique.length) return
  await db.transaction("rw", [db.mediaCache, db.hostAnswers], async () => {
    for (const address of unique) {
      await db.mediaCache.where("key").startsWith(mediaKeyPrefix(address)).delete()
      await db.hostAnswers.where("host").equals(address).delete()
    }
  })
}

/**
 * Removes a bot from this device. A removal made here leaves a tombstone, so the next sync carries it
 * to every device; one that came from sync (`remote`) needs none.
 */
export async function deleteProfile(id: string, { remote = false } = {}) {
  await db.transaction(
    "rw",
    [
      db.profiles,
      db.settings,
      db.conversations,
      db.tombstones,
      db.meetingRecordings,
      db.meetingChunks,
      db.missionShares,
      db.mediaCache,
      db.hostAnswers,
      db.sessionRows,
      db.sessionStates,
    ],
    async () => {
      const profile = await db.profiles.get(id)
      const dropped = await db.conversations.where("profileId").equals(id).toArray()
      await db.conversations.where("profileId").equals(id).delete()
      await forgetSessions([...dropped.map((chat) => chat.hermesSessionId), mainlessKey(id)])
      await dropRecordings(
        (await db.meetingRecordings.where("profileId").equals(id).primaryKeys()) as string[],
      )
      // A link made from the bot's research lapses on its own; with the bot gone, so does its row.
      await db.missionShares.where("profileId").equals(id).delete()
      // What its host answered, and the pictures it painted, are keyed by the host's address rather
      // than by the bot: another bot on the same host still reads them, so they go with the last bot
      // that host has.
      if (profile) {
        const shared = await db.profiles
          .filter((one) => one.id !== id && one.baseUrl === profile.baseUrl)
          .count()
        if (!shared) {
          await db.mediaCache.where("key").startsWith(mediaKeyPrefix(profile.baseUrl)).delete()
          await db.hostAnswers.where("host").equals(profile.baseUrl).delete()
        }
      }
      await db.settings.delete(speechSetupKey(id))
      await db.profiles.delete(id)
      if (!remote)
        await db.tombstones.put({ id: `bot:${id}`, profileId: id, deletedAt: Date.now() })
    },
  )
  void removeCanvasWidgetBot(id)
}

/** Removes every local bot a host linked, leaving each bot's tombstone for the `bots` document. */
export async function deleteHostBots(hostId: string) {
  for (const bot of await db.profiles.where("hostId").equals(hostId).toArray()) {
    await deleteProfile(bot.id)
  }
}

/** Everything this device holds, for Forget this device. */
export async function clearDeviceData() {
  await db.transaction(
    "rw",
    [
      db.profiles,
      db.conversations,
      db.vault,
      db.tombstones,
      db.settings,
      db.meetingRecordings,
      db.missionShares,
      db.meetingChunks,
      db.mediaCache,
      db.hostAnswers,
      db.sessionRows,
      db.sessionStates,
      db.dictationSamples,
      db.dictationAudio,
      db.dictationTests,
    ],
    async () => {
      await Promise.all([
        db.profiles.clear(),
        db.conversations.clear(),
        db.vault.clear(),
        db.tombstones.clear(),
        db.settings.clear(),
        db.meetingRecordings.clear(),
        db.missionShares.clear(),
        db.meetingChunks.clear(),
        db.mediaCache.clear(),
        db.hostAnswers.clear(),
        db.sessionRows.clear(),
        db.sessionStates.clear(),
        db.dictationSamples.clear(),
        db.dictationAudio.clear(),
        db.dictationTests.clear(),
      ])
    },
  )
  // What a module counted from those rows is no longer true.
  for (const listener of [...cleared]) listener()
}

export type * from "./chat-records.ts"
