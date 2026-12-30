/**
 * The reader's marks on a bot's threads: pin, mute, rename, archive, resolve and delete, as today's
 * app makes them. Each is written here first, so the list answers at once, and goes on to the host:
 * through the chat list's sync, and through the plugin's own route where Hermes keeps the flag too
 * (a pin or an archive on its session, a room's name and its end, a selection's batch).
 */
import { dropChats, markChat, syncChats, writeMarks } from "@/lib/chat-sync"
import { db, type Conversation, type Profile } from "@/lib/db"
import { recordRead } from "@/lib/read-sync"
import { WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { hasFeature, pluginCall, PluginRefused, type HostConnection } from "@/lib/plugin-info"
import { dismissThreadPushes } from "@/lib/push"
import { kindOf, PIN_FULL, PIN_LIMIT } from "@/lib/threads"
import { closeNow, startClose } from "@/lib/session-host"
import { randomId } from "@/lib/utils"

const hostOf = (bot: Profile): HostConnection => ({ baseUrl: bot.baseUrl, apiKey: bot.apiKey })

function writeSignal() {
  return AbortSignal.timeout(WRITE_TIMEOUT_MS)
}

/** Sends one write to the host, quietly: the mark already stands here, and sync carries it on. */
async function quietly(task: () => Promise<unknown>) {
  try {
    await task()
  } catch {
    // A pin is this store's own field, so the next merge carries the reader's mark on.
  }
}

/** Sends one write to the host; false when it refused or didn't answer. */
async function tried(task: () => Promise<unknown>) {
  try {
    await task()
    return true
  } catch {
    return false
  }
}

function roomId(chat: Conversation) {
  return (chat.room as { id?: string } | undefined)?.id ?? chat.id
}

/** Pins or unpins one thread. Answers the app's sentence when a sixth pin is refused. */
export async function togglePin(bot: Profile, id: string): Promise<string | undefined> {
  const chat = await db.conversations.get(id)
  if (!chat) return undefined
  const pinned = !chat.pinned
  if (pinned) {
    // Across the whole app, as today: every bot's pins count, archived ones never stand pinned.
    const count = await db.conversations.where("_pinned").equals(1).count()
    if (count >= PIN_LIMIT) return PIN_FULL
  }
  await markChat(id, { pinned, pinnedAt: pinned ? Date.now() : undefined })
  if (!chat.room && (await hasFeature(hostOf(bot), "session_pin")))
    await quietly(() =>
      pluginCall(hostOf(bot), `/chats/${encodeURIComponent(id)}/pinned`, {
        body: { pinned },
        signal: writeSignal(),
      }),
    )
  return undefined
}

export async function toggleMute(id: string) {
  const chat = await db.conversations.get(id)
  if (chat) await markChat(id, { muted: !chat.muted })
}

export async function renameThread(bot: Profile, id: string, title: string) {
  const chat = await db.conversations.get(id)
  if (!chat) return
  if (chat.room) {
    // A room's name is its Host's: the Host renames it, and the next merge carries the name here.
    if (!(await hasFeature(hostOf(bot), "rooms_write"))) return "This room’s host can’t rename it."
    const renamed = await tried(() =>
      pluginCall(hostOf(bot), `/rooms/${encodeURIComponent(roomId(chat))}`, {
        body: { event_id: randomId(), name: title },
        signal: writeSignal(),
      }),
    )
    if (!renamed) return `Couldn’t rename “${chat.title}”. Try again.`
    await db.conversations.update(id, { title })
    void syncChats([bot.id])
    return undefined
  }
  await markChat(id, { title, titleEdited: true })
  return undefined
}

/**
 * Archives or brings back threads; archiving clears a pin, as today. Hermes keeps a chat's archive on
 * its session, and the list's merge lays that flag back over the record, so the host's flag is
 * written before this device's mark is merged: merging first would hand the list back the old flag
 * and undo the archive. A batch reads back until the host has its rows. A refusal is said rather
 * than undone quietly by the next merge. A code session's work is closed before its flag, on the host
 * through the batch or from here for a plugin without one, as the session's own Archive orders them.
 */
export async function archiveThreads(
  bot: Profile,
  ids: string[],
  archived: boolean,
  /** The sessions' work was closed already, by the session's own Archive. */
  { closed = false } = {},
) {
  const at = Date.now()
  const chats = (await db.conversations.bulkGet(ids)).filter((c): c is Conversation => Boolean(c))
  const bots = await writeMarks(
    chats.map((chat) => chat.id),
    () =>
      archived
        ? { archived, archivedAt: at, pinned: false, pinnedAt: undefined }
        : { archived, archivedAt: undefined },
  )
  if (archived) dismissThreadPushes(chats)
  const host = hostOf(bot)
  const own = chats.filter((chat) => !chat.room)
  let landed = true
  let merge = true
  if (own.length) {
    const single = await hasFeature(host, "session_archive")
    // A code session's Archive closes its work first (ADR 0235), which the batch does on the host.
    const sessions = closed ? [] : own.filter((chat) => kindOf(chat) === "session")
    if (
      archived &&
      (await hasFeature(host, "batch")) &&
      (own.length > 1 || !single || sessions.length > 0)
    ) {
      const taken = await answerOf(() => startBatch(host, "archive", own))
      const settled = taken && (await settledBatch(host, taken))
      if (!taken) landed = false
      else if (!settled) {
        // The host is still working or lost the batch before its flag was written: do not merge the
        // mark back over an old flag, which would undo it. The next list pass takes up its answer.
        merge = false
      } else if (settled.refused?.length) {
        // The host finishes a batch as done with the rows it refused listed; the merge below hands
        // those rows their host flag back.
        landed = false
      }
    } else {
      // A session whose close the host didn't take keeps its flag, as the session's own Archive does.
      const unclosed = new Set<string>()
      if (archived && sessions.length) {
        const closes = await hasFeature(host, "closes")
        for (const chat of sessions) {
          const close = await answerOf(() =>
            closes ? startClose(host, chat.hermesSessionId) : closeNow(host, chat.hermesSessionId),
          )
          if (close?.state !== "closing" && close?.state !== "done") unclosed.add(chat.id)
        }
        if (unclosed.size) landed = false
        // Its marks go back as they were, so the merge carries no archive to a host without the flag.
        for (const { id, archived, archivedAt, pinned, pinnedAt } of sessions)
          if (unclosed.has(id))
            await writeMarks([id], () => ({ archived, archivedAt, pinned, pinnedAt }))
      }
      if (single)
        for (const chat of own)
          if (!unclosed.has(chat.id)) landed = (await archiveOne(host, chat, archived)) && landed
    }
  }
  if (merge) await syncChats(bots)
  if (!landed && own.length > 1)
    return archived
      ? "Couldn’t archive all of them on the host. Try again."
      : "Couldn’t bring all of them back on the host. Try again."
  if (!landed)
    return archived
      ? "Couldn’t archive it on the host. Try again."
      : "Couldn’t bring it back on the host. Try again."
  return undefined
}

/**
 * One chat's archive flag on the host. A chat made a moment ago may not have reached its host yet;
 * its session is on this device only until a merge lands, so merge once and ask again.
 */
async function archiveOne(
  host: HostConnection,
  chat: Conversation,
  archived: boolean,
): Promise<boolean> {
  const write = () =>
    pluginCall(host, `/chats/${encodeURIComponent(chat.id)}/archived`, {
      body: { archived },
      signal: writeSignal(),
    })
  try {
    await write()
    return true
  } catch (error) {
    if (!(error instanceof PluginRefused) || error.status !== 404) return false
  }
  await syncChats([chat.profileId])
  try {
    await write()
    return true
  } catch {
    return false
  }
}

/** Resolves coding sessions: a mark of the reader's, as today; Reopen clears it. */
export async function resolveThreads(ids: string[]) {
  const at = Date.now()
  const chats = (await db.conversations.bulkGet(ids)).filter((c): c is Conversation => Boolean(c))
  const bots = await writeMarks(ids, () => ({ resolvedAt: at }))
  if (bots.length) void syncChats(bots)
  dismissThreadPushes(chats)
}

export async function reopenThread(id: string) {
  await markChat(id, { resolvedAt: undefined })
}

/** Deletes threads; a room is disbanded on its Host instead, where its Host allows it. */
export async function removeThreads(bot: Profile, ids: string[]) {
  const chats = (await db.conversations.bulkGet(ids)).filter((c): c is Conversation => Boolean(c))
  const host = hostOf(bot)
  const rooms = chats.filter((chat) => chat.room)
  const own = chats.filter((chat) => !chat.room)
  if (rooms.length && !(await hasFeature(host, "rooms_write")))
    return "This room’s host can’t disband it."
  const gone: string[] = []
  for (const room of rooms) {
    const disbanded = await tried(() =>
      pluginCall(host, `/rooms/${encodeURIComponent(roomId(room))}/disband`, {
        body: { cancel_id: randomId() },
        signal: writeSignal(),
      }),
    )
    if (!disbanded) {
      await dropChats(gone)
      return `Couldn’t disband “${room.title}”. Try again.`
    }
    gone.push(room.id)
  }
  if (own.length && (await hasFeature(host, "batch")))
    await quietly(() => startBatch(host, "delete", own))
  const bots = await dropChats([...gone, ...own.map((chat) => chat.id)])
  if (bots.length) void syncChats(bots)
  return undefined
}

interface BatchRecord {
  id?: string
  state?: string
  refused?: { id: string; error: string }[]
}

const BATCH_FIRST_MS = 250
const BATCH_POLL_MS = 1_000
const BATCH_FOLLOW_MS = 2 * 60_000
const BATCH_MISSES = 3

async function answerOf<T>(task: () => Promise<T>): Promise<T | undefined> {
  try {
    return await task()
  } catch {
    return undefined
  }
}

/**
 * Reads a batch the host took back until it is done and answers its last record, whose `refused`
 * names the rows the host turned back; undefined says it is still running, lost or away.
 */
async function settledBatch(
  host: HostConnection,
  started: BatchRecord,
): Promise<BatchRecord | undefined> {
  let batch = started
  if (batch.state === "done") return batch
  if (batch.state !== "running" || !batch.id) return undefined
  const id = batch.id
  const until = Date.now() + BATCH_FOLLOW_MS
  let wait = BATCH_FIRST_MS
  let misses = 0
  while (batch.state === "running" && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, wait))
    wait = BATCH_POLL_MS
    try {
      batch = await pluginCall<BatchRecord>(host, `/batch/${encodeURIComponent(id)}`, {
        signal: writeSignal(),
      })
      misses = 0
    } catch {
      if (++misses >= BATCH_MISSES) return undefined
    }
  }
  return batch.state === "done" ? batch : undefined
}

function startBatch(host: HostConnection, verb: "archive" | "delete", chats: Conversation[]) {
  return pluginCall<BatchRecord>(host, "/batch", {
    body: {
      id: randomId(),
      verb,
      rows: chats.map((chat) => ({
        id: chat.id,
        kind: kindOf(chat) === "session" ? "session" : "chat",
        session: chat.hermesSessionId,
      })),
    },
    signal: writeSignal(),
  })
}

/** Marks a thread read up to now here and on the chat's host, so its dot goes on every device. */
export async function markRead(id: string) {
  await recordRead(id, Date.now())
}
