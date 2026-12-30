/**
 * A read status on its way to the host that owns the item: the batch, and the two requests.
 *
 * Every item a reader marks read — a chat, a session, a mission, a meeting, a canvas — lives on one
 * host, so its read moment goes there rather than into the account's documents, where each read cost
 * a Netlify request that checked the sign-in again (ADR 0254). A reader opens rows faster than a
 * request should be sent, so a read waits `BATCH_MS` for the ones beside it and travels with them:
 * one request per bot, whatever the reader opened.
 *
 * This is the wire and nothing else. What an answer lands in, and what a read does when no host here
 * keeps one, belong to the statuses themselves: `read-state.ts` registers where a host's answer goes
 * and carries a read this device can't place, so this module never writes a status (ADR 0254).
 */

import { db, type Profile } from "@/lib/db"
import { hasPluginFeature, mergeReads, pullReads } from "@/lib/hermes"
import { noteFailure, quietly } from "@/lib/report"

/**
 * How long a read waits for the ones beside it. Long enough to gather every row a screen opens at
 * once, short enough that the dot's news reaches another device while the reader is still looking.
 */
export const BATCH_MS = 2_000

/** What a read's answer lands in. */
export interface ReadSink {
  /** Takes the statuses a host answered with. */
  adopt(reads: Record<string, number>): void
}

let sink: ReadSink = { adopt: () => undefined }

/** The statuses register their own reader here, once, as this module loads beside them. */
export function registerReadSink(found: ReadSink) {
  sink = found
}

/** A bot's reads waiting for their request: one map per bot, the item the key. */
const waiting = new Map<string, { bot: Profile; reads: Record<string, number> }>()
let timer: number | undefined

/**
 * Queues one read for its item's host. A read only ever moves forward here too, so a row that
 * re-mounts on the same moment adds nothing to the batch, and the later of two moments is the one
 * that travels.
 */
export function sendRead(bot: Profile, item: string, at: number) {
  sendReads(bot, { [item]: at })
}

/**
 * Queues a batch of one host's reads — what a launch gives a bot whose plugin keeps them, so the
 * statuses this device already held reach the account's other devices after an upgrade (ADR 0254).
 */
export function sendReads(bot: Profile, reads: Record<string, number>) {
  const batch = waiting.get(bot.id) ?? { bot, reads: {} }
  let changed = false
  for (const [item, at] of Object.entries(reads)) {
    if ((batch.reads[item] ?? 0) >= at) continue
    batch.reads[item] = at
    changed = true
  }
  if (!changed) return
  waiting.set(bot.id, batch)
  if (timer !== undefined) return
  timer = window.setTimeout(() => void flushReads(), BATCH_MS)
}

/**
 * Sends every batch waiting, now, and takes what each host answers. A host that is away leaves its
 * reads on this device: the item isn't reachable there either, and the next launch's seed carries
 * them (ADR 0254).
 */
export async function flushReads(): Promise<void> {
  window.clearTimeout(timer)
  timer = undefined
  const batches = [...waiting.values()]
  waiting.clear()
  await Promise.all(
    batches.map(async ({ bot, reads }) => {
      try {
        sink.adopt(await mergeReads(bot, reads))
      } catch (error) {
        noteFailure(`Sending ${bot.name}'s reads`, error)
      }
    }),
  )
}

/** Whether a bot's plugin keeps read statuses at all: a host from before this row carries none. */
export async function keepsReads(bot: Profile): Promise<boolean> {
  return hasPluginFeature(bot, "read_sync")
}

/**
 * The bot whose plugin holds this item: the one a screen handed over, or — for a chat, which no
 * screen names — the one this device's own conversations hold it under. A canvas, a meeting and a
 * mission live in the screen that opened them, so those pass their bot and nothing is looked for.
 */
export async function botFor(
  item: string,
  host?: Profile | string,
): Promise<Profile | undefined> {
  if (typeof host === "string") return db.profiles.get(host)
  if (host) return host
  return hostOf(item)
}

/** The bot a chat's row belongs to, from this device's own conversations. */
async function hostOf(item: string): Promise<Profile | undefined> {
  try {
    const chat = await db.conversations.get(item)
    return chat ? await db.profiles.get(chat.profileId) : undefined
  } catch (error) {
    quietly("looking up a read's host")(error)
    return undefined
  }
}

/**
 * Takes every read status the bot's host keeps, which is what the events stream asks for when it
 * says one moved: another device's read clears this one's dot without waiting for a sync.
 */
export async function readReads(bot: Profile): Promise<void> {
  try {
    sink.adopt(await pullReads(bot))
  } catch (error) {
    quietly(`Reading ${bot.name}'s read statuses`)(error)
  }
}
