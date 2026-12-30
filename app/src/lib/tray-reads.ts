/**
 * Mark as read, pressed in the Android tray, as the page reads it: the presses the phone queued
 * while the app wasn't running (`TrayReads.kt`, handed over by the `Tray` plugin), each read through
 * the moment its notice reported (`notice-news.ts`), and the notices that landed meanwhile. Import-free,
 * so `scripts/test-tray-reads.mjs` runs it.
 */

/** One press: the chat, when it was pressed (this device's clock), and what it covered (the host's). */
export interface TrayRead {
  chat: string
  at: number
  through?: number
}

const CHAT = /^[A-Za-z0-9._-]{1,256}$/
const moment = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0

/** The queue as the phone handed it over: the latest press per chat, and nothing that isn't one. */
export function latestReads(rows: unknown): TrayRead[] {
  if (!Array.isArray(rows)) return []
  const reads = new Map<string, TrayRead>()
  for (const row of rows) {
    if (!row || typeof row !== "object") continue
    const { chat, at, through } = row as Record<string, unknown>
    if (typeof chat !== "string" || !CHAT.test(chat) || !moment(at)) continue
    const held = reads.get(chat)
    const covered = Math.max(held?.through ?? 0, moment(through) ? through : 0)
    reads.set(chat, {
      chat,
      at: Math.max(held?.at ?? 0, at),
      ...(covered ? { through: covered } : {}),
    })
  }
  return [...reads.values()]
}

/** One notice a phone received while the page wasn't running: what it was about, and when. */
export interface Arrival {
  /** The session the notice is about, as the plugin sent it: a chat's `hermesSessionId`. */
  session: string
  /** When this phone received it, on its own clock — the moment the dot is dated by. */
  at: number
  kind: string
}

/** How long an arrival is news for: a notice from days ago is history, not a dot. */
export const ARRIVAL_MS = 24 * 60 * 60 * 1000

/**
 * The kinds that mean a chat has something to read or answer — the same three the dot stands for
 * (ADR 0220). A routine's message, a project's setup, a mission's stage and a room's turn are news
 * of their own screens, which have no chat row to dot.
 */
const NEWS_KINDS = new Set(["run_done", "run_failed", "approval", "question", "plan"])

/**
 * The arrivals that are news, from the queue a phone kept while the app was closed — the Android
 * service's, or the browser's service worker's. The notification is the device's own record of the
 * moment, which is what makes a dot survive a host that has restarted since: nothing here asks the
 * host anything. One arrival a session — the latest — since two notices about one chat are one dot.
 */
export function newsArrivals(rows: unknown, now = Date.now()): Arrival[] {
  if (!Array.isArray(rows)) return []
  const latest = new Map<string, Arrival>()
  for (const row of rows) {
    if (!row || typeof row !== "object") continue
    const { session, at, kind } = row as Record<string, unknown>
    if (typeof session !== "string" || !CHAT.test(session)) continue
    if (!moment(at) || now - at > ARRIVAL_MS) continue
    if (typeof kind !== "string" || !NEWS_KINDS.has(kind)) continue
    const held = latest.get(session)
    if (!held || at > held.at) latest.set(session, { session, at, kind })
  }
  return [...latest.values()]
}
