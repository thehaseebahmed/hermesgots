import { useSyncExternalStore } from "react"

/** How often the ages the app draws are read again. */
const TICK_MS = 60_000

/**
 * One minute clock for every age the app draws, rather than a timer per row: a chat holds a row for
 * each of its messages, so a timer each would arm dozens to say the same second. The interval starts
 * with the first row that asks and keeps running for the page's life — a clock that stopped with the
 * last row would hand the next one an age from however long ago that was.
 */
let now = Date.now()
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

function subscribe(tell: () => void) {
  listeners.add(tell)
  if (!timer) {
    timer = setInterval(() => {
      now = Date.now()
      for (const listener of [...listeners]) listener()
    }, TICK_MS)
  }
  // A row mounting between ticks draws the moment the clock last knew, which on a page open a while
  // is a minute behind: it is brought up to now at once, after the commit rather than during it.
  queueMicrotask(() => {
    if (!listeners.has(tell)) return
    const fresh = Date.now()
    if (fresh - now < 1_000) return
    now = fresh
    for (const listener of [...listeners]) listener()
  })
  return () => {
    listeners.delete(tell)
  }
}

const read = () => now
/** A row with no age to draw asks nothing of the clock. */
const never = () => () => {}

/**
 * The moment a row is drawn at, read again every minute: an age under a message has to keep up with
 * a clock a chat stays open on, and a minute is as fine as those words get.
 */
export function useNow(on = true) {
  return useSyncExternalStore(on ? subscribe : never, read, read)
}
