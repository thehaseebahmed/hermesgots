/**
 * The conversation this device last drew (ADR 0240): the chat, room or project session Home opens
 * beside its tree at a two-pane width, while it was drawn within the hour.
 *
 * Kept in local storage rather than the account: where a reader was standing on one device is that
 * device's reading position, not a fact about the bots. The rule is pure but for the storage it is
 * handed, so a unit test drives it with a map and a clock.
 */
export const LAST_OPEN_KEY = "gots:last-open"

/** How long a memory stands: an hour, as the record ADR 0154 deleted kept it. */
export const LAST_OPEN_WINDOW_MS = 60 * 60 * 1000

/** The storage this module reads, where a page has one at all. */
type Store = Pick<Storage, "getItem" | "setItem">

function storageOf(store?: Store): Store | undefined {
  if (store) return store
  try {
    return globalThis.localStorage
  } catch {
    // Storage can be blocked; a page that cannot keep its place still draws its screens.
    return undefined
  }
}

/**
 * The conversation last drawn here, while it is inside the window — and nothing for one that is
 * older, for a value that is not the shape (a hand edit, a build that wrote another one), or for a
 * store that cannot be read. Never a throw on the app's own landing screen.
 */
export function readLastOpen(store?: Store, now = Date.now()): string | null {
  try {
    const raw = storageOf(store)?.getItem(LAST_OPEN_KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as { id?: unknown; at?: unknown } | null
    const { id, at } = value ?? {}
    if (typeof id !== "string" || !id || typeof at !== "number" || !Number.isFinite(at)) return null
    // A clock the device moved backwards reads as fresh rather than as a memory years old.
    return now - at <= LAST_OPEN_WINDOW_MS ? id : null
  } catch {
    // A store that refuses to be read is no memory, not a screen that failed.
    return null
  }
}

/**
 * Note `id` as the conversation this device last drew, with the clock it was drawn at. A second draw
 * takes the first's place; a store that refuses the write costs the screen nothing.
 */
export function writeLastOpen(id: string, store?: Store, now = Date.now()): void {
  try {
    storageOf(store)?.setItem(LAST_OPEN_KEY, JSON.stringify({ id, at: now }))
  } catch {
    // A full or blocked store is no reason for a screen not to draw.
  }
}
