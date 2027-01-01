/**
 * A chat's read moment travels to the host that owns it (ADR 0254), never in the chat-list record:
 * a read is not a change to the chat, and moving its merge clock would reorder every list on every
 * read. The host keeps one `{ id: at }` map per item, merges each moment forward-only, and answers
 * the whole map, so one `POST reads` both writes this device's read and teaches it the reads made
 * elsewhere. `Conversation.readAt` is the read point every dot and the Unread filter compare
 * against: this device's local mark and the host's status merged, never moving backwards.
 */
import { db, type Profile } from "@/lib/db"
import { READ_BATCH_MS, READ_TIMEOUT_MS } from "@/lib/freshness"
import { hasFeature, pluginCall, type HostConnection } from "@/lib/plugin-info"

/** The moments an answer really names: `{ id: at }`, both valid, so a bad payload writes nothing. */
export function parseReads(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  const reads: Record<string, number> = {}
  for (const [id, at] of Object.entries(raw)) {
    if (!id || id.length > 256) continue
    if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) continue
    const moment = Math.floor(at)
    if (moment <= 0) continue
    reads[id] = moment
  }
  return reads
}

const hostOf = (bot: Profile): HostConnection => ({ baseUrl: bot.baseUrl, apiKey: bot.apiKey })

/** Whether this host keeps read statuses at all; a plugin from before `read_sync` keeps none. */
export function keepsReads(bot: Profile): Promise<boolean> {
  return hasFeature(hostOf(bot), "read_sync")
}

/**
 * Moves one chat's read point forward here, on this device's mark. A moment that is not later or
 * not a real positive whole moment writes nothing, so a re-mounted thread costs nothing.
 */
async function moveRead(id: string, at: number): Promise<string | undefined> {
  const moment = Math.floor(at)
  if (!Number.isFinite(moment) || moment <= 0) return undefined
  let owner: string | undefined
  await db.transaction("rw", db.conversations, async () => {
    const chat = await db.conversations.get(id)
    if (!chat) return
    const held = typeof chat.readAt === "number" ? chat.readAt : 0
    if (held >= moment) return
    await db.conversations.update(id, { readAt: moment })
    owner = chat.profileId
  })
  return owner
}

/** The statuses one bot's host answered with, adopted forward-only into this device's chats. */
export async function adoptReads(bot: Profile, reads: Record<string, number>): Promise<void> {
  const wanted = Object.entries(parseReads(reads))
  if (!wanted.length) return
  await db.transaction("rw", db.conversations, async () => {
    for (const [id, at] of wanted) {
      const chat = await db.conversations.get(id)
      if (!chat || chat.profileId !== bot.id) continue
      const held = typeof chat.readAt === "number" ? chat.readAt : 0
      if (held >= at) continue
      await db.conversations.update(id, { readAt: at })
    }
  })
}

/** A bot's reads waiting for their request: one map per bot, the item the key. */
const waiting = new Map<string, { bot: Profile; reads: Record<string, number> }>()
let timer: ReturnType<typeof setTimeout> | undefined

/** Queues one read for its item's host, forward-only, batched beside the reads around it. */
export function sendRead(bot: Profile, item: string, at: number): void {
  sendReads(bot, { [item]: at })
}

/** Queues one host's reads, keeping the later moment per item and sending two seconds after. */
export function sendReads(bot: Profile, reads: Record<string, number>): void {
  const batch = waiting.get(bot.id) ?? { bot, reads: {} }
  let moved = false
  for (const [item, at] of Object.entries(parseReads(reads))) {
    if ((batch.reads[item] ?? 0) >= at) continue
    batch.reads[item] = at
    moved = true
  }
  if (!moved) return
  waiting.set(bot.id, batch)
  if (timer !== undefined) return
  timer = setTimeout(() => void flushReads(), READ_BATCH_MS)
}

/** Sends every batch waiting now, one `POST reads` per host, and adopts what each host answers. */
export async function flushReads(): Promise<void> {
  clearTimeout(timer)
  timer = undefined
  const batches = [...waiting.values()]
  waiting.clear()
  await Promise.all(
    batches.map(async ({ bot, reads }) => {
      try {
        const answer = await pluginCall<{ reads?: unknown }>(hostOf(bot), "/reads", {
          body: { reads },
          keepalive: true,
        })
        await adoptReads(bot, parseReads(answer?.reads))
      } catch {
        // The host is away: the local read still clears this device's dot, and the next chat-list
        // pass seeds it to the host (ADR 0254).
      }
    }),
  )
}

/** A page closing inside the batch window still sends what waits, with keepalive outliving it. */
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => void flushReads())
}

/**
 * Marks one chat read here as of `at`, moving its read point forward, then carries it to the chat's
 * host when that host keeps read statuses. The local write lands first, so the dot clears at once.
 */
export async function recordRead(id: string, at: number): Promise<void> {
  const owner = await moveRead(id, at)
  if (!owner) return
  void carry(id, at, owner)
}

async function carry(id: string, at: number, profileId: string): Promise<void> {
  try {
    const bot = await db.profiles.get(profileId)
    if (!bot || bot.disabled || !bot.apiKey) return
    if (await keepsReads(bot)) sendRead(bot, id, at)
  } catch {
    // Finding the host is best effort; the local read stands.
  }
}

/** Frame-driven reads share one request per bot: overlapping frames ask again once, not in parallel. */
const reading = new Map<string, { running: Promise<void>; again: boolean }>()

/**
 * Reads every status this bot's host holds, for the stream's `reads` frame: another device's read
 * clears this device's dot without a chat-list pass. A host that didn't answer keeps what it had.
 */
export function readReads(bot: Profile): Promise<void> {
  if (bot.disabled || !bot.apiKey) return Promise.resolve()
  const held = reading.get(bot.id)
  if (held) {
    held.again = true
    return held.running
  }
  const state = { running: Promise.resolve(), again: false }
  state.running = (async () => {
    try {
      const answer = await pluginCall<{ reads?: unknown }>(hostOf(bot), "/reads", {
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      })
      await adoptReads(bot, parseReads(answer?.reads))
    } catch {
      // The host is away: the next chat-list pass or reads frame tries again.
    } finally {
      if (reading.get(bot.id) === state) reading.delete(bot.id)
      if (state.again) {
        state.again = false
        void readReads(bot)
      }
    }
  })()
  reading.set(bot.id, state)
  return state.running
}

/**
 * Seeds this bot's local chat read moments to its host and adopts every status that host answers
 * with. The chat-list pass calls this after merging the list, so a chat that arrived from another
 * device is already here to take its status. A host without `read_sync` is sent nothing.
 */
export async function syncReads(bot: Profile): Promise<void> {
  if (bot.disabled || !bot.apiKey) return
  if (!(await keepsReads(bot))) return
  const chats = await db.conversations.where("profileId").equals(bot.id).toArray()
  const local: Record<string, number> = {}
  for (const chat of chats) {
    const at = chat.readAt
    if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) continue
    const moment = Math.floor(at)
    if (moment > 0) local[chat.id] = moment
  }
  try {
    const answer = await pluginCall<{ reads?: unknown }>(hostOf(bot), "/reads", {
      body: { reads: local },
    })
    await adoptReads(bot, parseReads(answer?.reads))
  } catch {
    // A host that didn't answer keeps no new status; the next chat-list pass seeds again.
  }
}
