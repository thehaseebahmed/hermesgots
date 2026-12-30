import { useSyncExternalStore } from "react"

import { BUSY_WORD_MS, busyWord, type BusyKind } from "@/lib/busy-words"

/**
 * The status word for a kind of work, moved on every `BUSY_WORD_MS` while `kind` is asked for.
 *
 * One clock for every row dressed in it: `busyWord` is the word *for a moment*, so two rows that each
 * kept their own timer would drift with their mounts — the bar over a thread reading one word while
 * the reply's own foot under it reads the next (ADR 0196). The moment is the page's, read once, so
 * every row that asks arrives at the same word.
 */
let now = Date.now()
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined

const next = () => {
  now = Date.now()
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  // A page open without a dressed row starts its clock at the mounting, not at the module's load.
  if (!listeners.size) now = Date.now()
  listeners.add(listener)
  timer ??= setInterval(next, BUSY_WORD_MS)
  return () => {
    listeners.delete(listener)
    if (listeners.size || !timer) return
    clearInterval(timer)
    timer = undefined
  }
}

const moment = () => now

export function useBusyWord(kind: BusyKind | undefined, seed: string) {
  const at = useSyncExternalStore(subscribe, moment, moment)
  return kind ? busyWord(kind, seed, at) : undefined
}
