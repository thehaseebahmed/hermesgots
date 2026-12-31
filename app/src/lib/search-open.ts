/**
 * Whether Search is up, and what it was left with. Every page's magnifier, the sidebar's Search
 * button and Ctrl K open the one layer over the whole app, so it is held here rather than in a hub.
 * What was opened last and searched before is this device's own memory, never synced.
 */
import { onDeviceCleared } from "@/lib/db"
import { readLocal, writeLocal } from "@/lib/local"
import { withAsked, type Narrowing } from "@/lib/search"

const ASKED = "search-asked"
const OPENED = "search-opened"
/** How many opened things are remembered: more than are shown, since some will be gone. */
const OPENED_MOST = 12

interface Open {
  shown: boolean
  query: string
  narrowing: Narrowing
}

const CLOSED: Open = { shown: false, query: "", narrowing: {} }
let now: Open = CLOSED
/** What search opened, and the page it lay over: Back from the one to the other brings it up again. */
let left: { to: string; over: string } | undefined
const listeners = new Set<() => void>()

function set(next: Partial<Open>) {
  now = { ...now, ...next }
  for (const listener of listeners) listener()
}

export function subscribeSearch(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const searchNow = () => now

export function openSearch() {
  left = undefined
  set({ ...CLOSED, shown: true })
}
export const closeSearch = () => set({ shown: false })
export const setSearchQuery = (query: string) => set({ query })
export const setSearchNarrowing = (narrowing: Narrowing) => set({ narrowing })

/** Notes that search opened `to` from over the page whose history key is `over`. */
export function noteLeft(to: string, over: string) {
  left = { to, over }
}

/** Whether going back from `from` to the page `key` is the way back to the search it was opened from. */
export const cameFromSearch = (from: string, key: string) => left?.to === from && left.over === key

export function reopenSearch() {
  left = undefined
  set({ shown: true })
}

function readList(key: string): string[] {
  try {
    const value = JSON.parse(readLocal(key) ?? "[]") as unknown
    return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []
  } catch {
    return []
  }
}

/** The last searches that opened something, newest first. */
export const askedBefore = () => readList(ASKED)
export function noteAsked(words: string) {
  if (words) writeLocal(ASKED, JSON.stringify(withAsked(askedBefore(), words)))
}

/** The addresses of what was opened last, newest first. */
export const openedLast = () => readList(OPENED)

/** A page of one thing of a bot's; a place, a new thread or a run is none. */
const THING =
  /^\/bot\/[^/]+\/(?:threads|rooms|meetings|research|canvas|shelf|routines|projects)\/(?!new$)[^/]+$/
export function noteOpened(path: string) {
  if (!THING.test(path)) return
  const next = [path, ...openedLast().filter((one) => one !== path)].slice(0, OPENED_MOST)
  writeLocal(OPENED, JSON.stringify(next))
}

// A forgotten device forgets what was searched on it too.
onDeviceCleared(() => {
  writeLocal(ASKED, null)
  writeLocal(OPENED, null)
  now = CLOSED
  left = undefined
})
