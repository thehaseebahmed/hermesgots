/**
 * Each bot's chat list, merged with its plugin's (`GET/POST /chats`): records earlier versions of
 * Gots read too, so they share the pins, archives, mutes, titles and rooms a reader makes on
 * either. Last write wins, record by record (`lib/merge.ts`); a chat removed here leaves a `chat:`
 * tombstone until the merged list carries the removal.
 *
 * Unlike the bots document this needs no sync key: the list lives on the bot's own host.
 */

import { liveQuery } from "dexie"

import { db, forgetSessions, type Conversation, type Profile, type Tombstone } from "@/lib/db"
import { equal } from "@/lib/equal"
import { CHATS_MERGE_WAIT_MS, LIST_MS, READ_TIMEOUT_MS, SAFETY_MS } from "@/lib/freshness"
import { hostOriginUrl, profileSlugOf } from "@/lib/host-url"
import { hostWorkState, onHostFrame, subscribeHostStream, watchHostStream } from "@/lib/host-stream"
import { mergeDocs, type Doc, type Entry } from "@/lib/merge"
import { hasFeature, pluginCall } from "@/lib/plugin-info"
import { readReads, syncReads } from "@/lib/read-sync"
import { seats } from "@/lib/rooms"

/** The fields a chat's record carries: earlier versions of Gots' too, so neither drops any. */
export const CHAT_FIELDS = [
  "title",
  "titleEdited",
  "hermesSessionId",
  "createdAt",
  "updatedAt",
  "projectId",
  "routine",
  "line",
  "hidden",
  "resolvedAt",
  "discardedAt",
  "archivedAt",
  "draftAt",
  "draftText",
  "opener",
  "openerAt",
  "mode",
  "modelChoice",
  "thinking",
  "task",
  "muted",
  "pinned",
  "pinnedAt",
  "archived",
  "main",
  "room",
  "canvasId",
] as const

/** The fields a room's record may say; the rest of a room's row is this device's. */
// `glance` is the plugin's last look at the room for its row (ADR 0307); an older plugin sends none.
const ROOM_FIELDS = ["title", "createdAt", "updatedAt", "room", "glance"] as const

type Value = Record<string, unknown>

// A plugin older than `draft_text` refuses a record over its 16 KB cap, failing the whole merge.
const DRAFT_RECORD_CAP = 64 * 1024
const encoder = new TextEncoder()

function carriesDraft(value: Value) {
  return value.draftAt !== undefined && Boolean(value.draftText)
}

async function localChats(
  profileId: string,
  { drafts, marks, tombstones }: { drafts: boolean; marks: boolean; tombstones: Tombstone[] },
) {
  const doc: Doc<Value> = {}
  // A room's marks travel as a record of their own, only to a plugin that lays them back over the room.
  // Every bot the room's roster seats carries them, not only the bot whose list brought it here.
  const bots = marks ? await db.profiles.toArray() : []
  if (marks)
    for (const room of await db.conversations.where("_isRoom").equals(1).toArray()) {
      const marksAt = room.roomMarksAt as number | undefined
      if (!marksAt || !seats(room, profileId, bots)) continue
      doc[room.id] = {
        at: marksAt,
        value: {
          roomMarks: {
            pinned: Boolean(room.pinned),
            pinnedAt: (room.pinnedAt as number | undefined) ?? 0,
            archived: Boolean(room.archived),
            marksAt,
          },
        },
      }
    }
  for (const chat of await db.conversations.where("profileId").equals(profileId).toArray()) {
    // A room is projected into every read of the list, never stored as a chat, so never sent as one.
    if (chat.room) continue
    const value = Object.fromEntries(CHAT_FIELDS.map((field) => [field, chat[field]])) as Value
    if (
      !carriesDraft(value) ||
      !drafts ||
      encoder.encode(JSON.stringify(value)).length > DRAFT_RECORD_CAP
    )
      delete value.draftText
    doc[chat.id] = { at: chat.changedAt, value }
  }
  for (const tombstone of tombstones)
    doc[tombstone.id.slice("chat:".length)] = { at: tombstone.deletedAt, deleted: true }
  return doc
}

/** What one pass writes: rows to put, rows to drop, and the tombstones the list has now carried. */
interface Writes {
  /** Each row's synced fields; the rest of the row is read again where it is written. */
  put: (Value & { id: string })[]
  drop: string[]
}

/**
 * The archive clock a pulled record carries. A record that has none keeps the clock this device
 * already gave it, and a row that has just gone from live to archived takes the record's own clock.
 * An older archive with no clock stays undated rather than borrowing a later mark's clock.
 */
export function archiveClock(
  value: Record<string, unknown>,
  existing: Conversation | undefined,
  at: number,
): number | undefined {
  if (!value.archived) return undefined
  if (typeof value.archivedAt === "number") return value.archivedAt
  if (typeof existing?.archivedAt === "number") return existing.archivedAt as number
  return existing?.archived ? undefined : at
}

/** Reads every pulled row in one go, works out each write here, and applies them in one transaction. */
async function applyChats(profileId: string, pull: [string, Entry<Value>][]) {
  const found = await db.conversations.bulkGet(pull.map(([id]) => id))
  const writes: Writes = { put: [], drop: [] }
  pull.forEach(([id, entry], at) => {
    const existing = found[at]
    // Bots on one server share its list; each chat stays with the bot that has it. A room is its
    // Host's, so any of its bots may carry the record.
    if (existing && !existing.room && existing.profileId !== profileId) return
    if (existing?.room ?? entry.value?.room)
      return roomWrite(id, entry, existing, profileId, writes)
    if (entry.deleted) {
      if (existing) writes.drop.push(id)
      return
    }
    const value = entry.value
    if (!value) return
    // Field by field, so a record that dropped one (a reopened session) clears it here too.
    const synced: Value = Object.fromEntries(CHAT_FIELDS.map((field) => [field, value[field]]))
    synced.archivedAt = archiveClock(synced, existing, entry.at)
    // A record naming no model has nothing to say about the chat's pick.
    if (value.modelChoice === undefined) delete synced.modelChoice
    // An older record with no level leaves the chat's own where it is.
    if (value.thinking === undefined) delete synced.thinking
    if (!carriesDraft(value)) delete synced.draftText
    if (existing && existing.changedAt === entry.at && sameFields(existing, synced)) return
    writes.put.push({ ...synced, id, profileId, changedAt: entry.at })
  })
  if (!writes.put.length && !writes.drop.length) return
  await db.transaction(
    "rw",
    [db.conversations, db.tombstones, db.sessionRows, db.sessionStates, db.roomLog],
    async () => {
      // Read again inside the transaction, so this device's own fields (a read mark, a kept line)
      // written while the host answered are kept beside the synced ones.
      const now = await db.conversations.bulkGet(writes.put.map((row) => row.id))
      const dropping = writes.drop.length ? await db.conversations.bulkGet(writes.drop) : []
      await db.conversations.bulkPut(
        writes.put.map((row, at) => ({ ...now[at], ...row }) as Conversation),
      )
      await db.conversations.bulkDelete(writes.drop)
      await db.roomLog.where("roomId").anyOf(writes.drop).delete()
      await forgetSessions(
        dropping.flatMap((chat) =>
          typeof chat?.hermesSessionId === "string" ? [chat.hermesSessionId] : [],
        ),
      )
      await db.tombstones.bulkDelete(
        writes.put.filter((row) => !row.room).map((row) => `chat:${row.id}` as const),
      )
    },
  )
}

function sameFields(existing: Conversation, synced: Value) {
  return Object.keys(synced).every((field) => equal(existing[field], synced[field]))
}

function roomWrite(
  id: string,
  entry: Entry<Value>,
  existing: Conversation | undefined,
  profileId: string,
  writes: Writes,
) {
  if (entry.deleted) {
    // The Host's disband: the row goes, and no tombstone, since a room was never stored as a chat.
    if (existing) writes.drop.push(id)
    return
  }
  const value = entry.value
  if (!value) return
  const patch: Value = {}
  for (const field of ROOM_FIELDS) {
    if (value[field] === undefined) continue
    // A Host that answers no members has said nothing about them.
    const members = (value.room as { members?: unknown[] } | undefined)?.members
    if (field === "room" && existing?.room && !members?.length) continue
    patch[field] = value[field]
  }
  const marksAt = value.marksAt as number | undefined
  if (marksAt !== undefined && marksAt > ((existing?.roomMarksAt as number | undefined) ?? 0))
    Object.assign(patch, {
      pinned: value.pinned,
      pinnedAt: value.pinnedAt,
      archived: value.archived,
      roomMarksAt: marksAt,
    })
  if (existing && existing.changedAt === entry.at && sameFields(existing, patch)) return
  writes.put.push({
    ...patch,
    id,
    // A room keeps the bot that first merged it, so it doesn't hop between bots on every pass. That
    // bot only says which Host the room answers on: the roster decides whose lists it shows in.
    profileId: existing?.profileId ?? profileId,
    hermesSessionId: (existing?.hermesSessionId as string | undefined) ?? id,
    changedAt: entry.at,
  } as Conversation)
}

/**
 * A room's record as one of its writes answered it (a create, a rename): written the way a merge
 * writes it, so the row a write lands and the row the next merge lands cannot drift (ADR 0123).
 */
export async function writeRoomRecord(id: string, entry: Entry<Value>, profileId: string) {
  const writes: Writes = { put: [], drop: [] }
  roomWrite(id, entry, await db.conversations.get(id), profileId, writes)
  if (!writes.put.length && !writes.drop.length) return
  await db.transaction("rw", [db.conversations, db.roomLog], async () => {
    const now = await db.conversations.bulkGet(writes.put.map((row) => row.id))
    await db.conversations.bulkPut(
      writes.put.map((row, at) => ({ ...now[at], ...row }) as Conversation),
    )
    await db.conversations.bulkDelete(writes.drop)
    await db.roomLog.where("roomId").anyOf(writes.drop).delete()
  })
}

/** Merges one bot's list with its plugin's; false when its host didn't answer. */
async function mergeBot(profile: Profile): Promise<boolean> {
  const host = { baseUrl: profile.baseUrl, apiKey: profile.apiKey }
  const [drafts, marks] = await Promise.all([
    hasFeature(host, "draft_text"),
    hasFeature(host, "room_marks"),
  ])
  // This bot's tombstones, read once for what is sent and for what the answer has carried.
  const tombstones = (await db.tombstones.where("id").startsWith("chat:").toArray()).filter(
    (tombstone) => tombstone.profileId === profile.id,
  )
  const local = await localChats(profile.id, { drafts, marks, tombstones })
  let merged: Doc<Value>
  try {
    const answer = await pluginCall<{ chats?: Doc<Value> }>(host, "/chats", {
      body: { chats: local },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    })
    merged = answer.chats ?? {}
  } catch {
    return false
  }
  // A room the Host retired is gone whatever clock this device marked it at.
  if (marks)
    for (const id of Object.keys(merged))
      if (merged[id].deleted && local[id]?.value?.roomMarks) delete local[id]
  await applyChats(profile.id, mergeDocs(merged, local).pull)
  const carried = tombstones.filter(
    (tombstone) => merged[tombstone.id.slice("chat:".length)]?.at === tombstone.deletedAt,
  )
  if (carried.length) await db.tombstones.bulkDelete(carried.map((tombstone) => tombstone.id))
  return true
}

const running = new Map<string, Promise<boolean>>()

/**
 * Merges these bots' lists now (every bot's when none is named); waits at most `waitMs`.
 * Says whether every list asked for was answered and merged in that time.
 */
export async function syncChats(ids?: string[], waitMs = CHATS_MERGE_WAIT_MS): Promise<boolean> {
  const bots = (await db.profiles.toArray()).filter(
    (bot) => !bot.disabled && bot.apiKey && (!ids || ids.includes(bot.id)),
  )
  const passes = bots.map((bot) => {
    const known = running.get(bot.id)
    if (known) return known
    const pass = mergeBot(bot)
      .then(async (merged) => {
        if (merged) await syncReads(bot)
        return merged
      })
      .catch(() => false)
      .finally(() => running.delete(bot.id))
    running.set(bot.id, pass)
    return pass
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const merged = await Promise.race([
      Promise.all(passes),
      new Promise<boolean[]>((resolve) => {
        timer = setTimeout(() => resolve([]), waitMs)
      }),
    ])
    return merged.length > 0 && merged.every(Boolean)
  } finally {
    clearTimeout(timer)
  }
}

let started = false
let watched: Profile[] = []
let watchKey = ""
let releaseWatch: (() => void) | undefined
let stops: (() => void)[] = []
let timer: ReturnType<typeof setTimeout> | undefined

/** The bots whose chat lists and read statuses this app follows: enabled ones with a key. */
const activeBots = () => watched.filter((bot) => !bot.disabled && bot.apiKey && bot.baseUrl.trim())

/** The chat-list timer drops to the safety net while every host it reads is streaming. */
function chatsPace() {
  const bots = activeBots()
  if (!bots.length) return LIST_MS
  const hosts = [...new Set(bots.map((bot) => hostOriginUrl(bot.baseUrl)))]
  return hosts.every((host) => hostWorkState(host).stream) ? SAFETY_MS : LIST_MS
}

/** Watches the host stream for the profiles this app holds and hears their chat and read changes. */
function followProfiles(rows: Profile[]) {
  watched = rows
  const bots = activeBots()
  const key = bots
    .map(
      (bot) => `${bot.id}\n${bot.baseUrl}\n${bot.apiKey}\n${profileSlugOf(bot)}\n${bot.createdAt}`,
    )
    .sort()
    .join("\n\n")
  if (key === watchKey) return
  watchKey = key
  for (const stop of stops) stop()
  stops = []
  releaseWatch?.()
  releaseWatch = undefined
  if (!bots.length) return
  releaseWatch = watchHostStream(bots)
  for (const bot of bots) {
    stops.push(
      onHostFrame(bot.id, (frame) => {
        if (frame.kind === "chats") void syncChats([bot.id])
        else if (frame.kind === "reads") void readReads(bot)
      }),
    )
  }
}

function scheduleChats() {
  if (timer !== undefined) clearTimeout(timer)
  timer = setTimeout(() => {
    if (document.visibilityState === "visible") void syncChats()
    scheduleChats()
  }, chatsPace())
}

/** Keeps every bot's list merged: now, each minute while the app shows, and when it comes back. */
export function startChatSync() {
  if (started) return
  started = true
  void syncChats()
  liveQuery(() => db.profiles.toArray()).subscribe(
    (rows) => {
      followProfiles(rows)
      if (timer !== undefined) scheduleChats()
    },
    () => undefined,
  )
  subscribeHostStream(() => {
    if (timer !== undefined) scheduleChats()
  })
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncChats()
  })
  scheduleChats()
}

/**
 * Writes chats' own fields in one transaction, moving the clock sync merges on, without sending them;
 * answers the bots whose lists moved, for the caller to merge once.
 */
export async function writeMarks(ids: string[], changesOf: (chat: Conversation) => Value) {
  const at = Date.now()
  const bots = new Set<string>()
  await db.transaction("rw", db.conversations, async () => {
    for (const chat of await db.conversations.bulkGet(ids)) {
      if (!chat) continue
      // A room's marks have a clock of their own; every other field of a room is the Host's.
      await db.conversations.update(
        chat.id,
        chat.room ? { ...changesOf(chat), roomMarksAt: at } : { ...changesOf(chat), changedAt: at },
      )
      bots.add(chat.profileId)
    }
  })
  return [...bots]
}

/** Writes a chat's own fields, moving the clock sync merges on, and sends it on. */
export async function markChat(id: string, changes: Value) {
  const bots = await writeMarks([id], () => changes)
  if (bots.length) void syncChats(bots)
}

/** Removes chats here in one transaction, leaving the tombstones that carry each removal. */
export async function dropChats(ids: string[]) {
  const at = Date.now()
  const bots = new Set<string>()
  await db.transaction(
    "rw",
    [db.conversations, db.tombstones, db.sessionRows, db.sessionStates, db.roomLog],
    async () => {
      const dropped: string[] = []
      for (const chat of await db.conversations.bulkGet(ids)) {
        if (!chat) continue
        if (typeof chat.hermesSessionId === "string") dropped.push(chat.hermesSessionId)
        await db.conversations.delete(chat.id)
        // A room's page of the log is this device's copy of the Host's, and goes with the room.
        if (chat.room) {
          await db.roomLog.where("roomId").equals(chat.id).delete()
          continue
        }
        await db.tombstones.put({ id: `chat:${chat.id}`, profileId: chat.profileId, deletedAt: at })
        bots.add(chat.profileId)
      }
      await forgetSessions(dropped)
    },
  )
  return [...bots]
}

/** Removes a chat here and leaves the tombstone that carries the removal to the plugin. */
export async function removeChat(id: string) {
  const bots = await dropChats([id])
  if (bots.length) void syncChats(bots)
}
