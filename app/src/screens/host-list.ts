/**
 * A list a host keeps, read while its place shows: on change frames while the host stream is open
 * and otherwise once a minute, and every few seconds while the host is working on something.
 * Meetings, Research, Canvas and Shelf read their lists this way. Each place says how one round
 * reads its list and when it is busy; this hook keeps what each host last answered (the newest
 * dozen, since Lineup reads every bot’s at once), reads again on a reread, and reads the open item
 * at once when it opens.
 */
import { useEffect, useEffectEvent, useRef, useState } from "react"

import { HOST_WORK_MS, LIST_MS, READ_TIMEOUT_MS, SAFETY_MS } from "@/lib/freshness"
import { NO_KINDS, NO_PROFILES, useHostChanges } from "@/lib/host-stream"
import type { Profile } from "@/lib/db"
import { onReconnect } from "@/lib/reach"
import { useOnline } from "@/lib/use-reach"
import type { HostConnection } from "@/lib/plugin-info"

export interface Listed<T, D> {
  key: string
  /** Undefined until the host first answers. */
  items?: T[]
  /** Items read on their own, by id. */
  details: Record<string, D>
  /** Why the host can't keep this list, as it says. */
  unavailable: string
  failed?: boolean
  /** Items whose own read failed last round, so their page says so rather than drawing empty. */
  unread?: string[]
}

/** What one host's list was, per host, so a place coming back draws at once. */
export type ListCache<T, D> = Map<string, Listed<T, D>>

const HELD_HOSTS = 12

const keyOf = (host: HostConnection | undefined) => (host ? `${host.baseUrl}\n${host.apiKey}` : "")

/** Keeps a host's list, the newest dozen only. */
function hold<T, D>(cache: ListCache<T, D>, held: Listed<T, D>) {
  cache.delete(held.key)
  cache.set(held.key, held)
  for (const old of cache.keys()) {
    if (cache.size <= HELD_HOSTS) break
    cache.delete(old)
  }
}

export interface HostListOptions<T, D> {
  onScreen: boolean
  /** Reads every few seconds instead of once a minute. */
  busy: (held: Listed<T, D> | undefined) => boolean
  /**
   * One round: reads the host and says how the list changes. A throw marks the list failed. `stop`
   * ends when the place leaves the screen or the host changes; nothing read after that is kept.
   */
  step: (
    host: HostConnection,
    held: Listed<T, D> | undefined,
    stop: AbortSignal,
  ) => Promise<(was: Listed<T, D>) => Listed<T, D>>
  /** The item open now, read on its own as soon as it opens. */
  open?: string
  readOne?: (host: HostConnection, id: string, signal: AbortSignal) => Promise<D>
  /** How often to read when idle and when busy; a minute and a few seconds unless said. */
  idleMs?: number
  busyMs?: number
  /** The bot this list reads for, so its change frames wake it and its host's timer drops. */
  profile?: Profile
  /** The change kinds that wake this list. */
  kinds?: readonly string[]
}

export function useHostList<T, D>(
  host: HostConnection | undefined,
  cache: ListCache<T, D>,
  options: HostListOptions<T, D>,
) {
  const { onScreen, open } = options
  const key = keyOf(host)
  const [held, setHeldState] = useState<Listed<T, D> | undefined>(() => cache.get(key))
  const set = (change: (was: Listed<T, D>) => Listed<T, D>) =>
    setHeldState((was) => {
      const base =
        was?.key === key ? was : (cache.get(key) ?? { key, details: {}, unavailable: "" })
      const next = change(base)
      hold(cache, next)
      return next
    })
  const [round, setRound] = useState(0)
  const mine = held?.key === key ? held : cache.get(key)
  const busy = options.busy(mine)
  const profile = options.profile
  const streaming = useHostChanges(
    host && onScreen && profile ? [profile] : NO_PROFILES,
    options.kinds ?? NO_KINDS,
    () => setRound((n) => n + 1),
  )
  const pace = streaming
    ? SAFETY_MS
    : busy
      ? (options.busyMs ?? HOST_WORK_MS)
      : (options.idleMs ?? LIST_MS)

  /** The read under way. One that was called off, its page left, holds back no other. */
  const reading = useRef<AbortSignal>(undefined)
  const step = useEffectEvent(async (stop: AbortSignal) => {
    if (!host || (reading.current && !reading.current.aborted)) return
    reading.current = stop
    try {
      const change = await options.step(host, mine, stop)
      if (!stop.aborted) set(change)
    } catch {
      if (!stop.aborted) set((was) => ({ ...was, failed: true }))
    } finally {
      if (reading.current === stop) reading.current = undefined
    }
  })

  // A new host, a return to the place or a reread reads now; a change of pace waits it out. The read
  // as the place opens is answered from the device's own copy when nothing can be asked, so only the
  // next round waits for a network; the round after the network returns is made at once.
  const online = useOnline()
  const [back, setBack] = useState(0)
  useEffect(() => onReconnect(() => setBack((n) => n + 1)), [])
  const started = useRef("")
  useEffect(() => {
    if (!host || !onScreen) {
      started.current = ""
      return
    }
    const stop = new AbortController()
    let timer: number | undefined
    const tick = async () => {
      if (document.visibilityState === "visible") await step(stop.signal)
      if (!stop.signal.aborted && online) timer = window.setTimeout(() => void tick(), pace)
    }
    const mark = `${key}\n${round}`
    if (started.current !== mark) {
      started.current = mark
      void tick()
    } else if (online) timer = window.setTimeout(() => void tick(), pace)
    return () => {
      stop.abort()
      window.clearTimeout(timer)
    }
  }, [host, key, onScreen, pace, round, online, back])

  // The item opened is read at once, not at the next round.
  const keepOne = useEffectEvent((id: string, detail: D) =>
    set((was) => ({ ...was, details: { ...was.details, [id]: detail } })),
  )
  const readOne = useEffectEvent((h: HostConnection, id: string, signal: AbortSignal) =>
    options.readOne?.(h, id, signal),
  )
  const reads = Boolean(options.readOne)
  useEffect(() => {
    if (!host || !onScreen || !open || !reads) return
    let gone = false
    readOne(host, open, AbortSignal.timeout(READ_TIMEOUT_MS))?.then(
      (detail) => !gone && keepOne(open, detail),
      () => {}, // The next round reads it again.
    )
    return () => {
      gone = true
    }
  }, [host, onScreen, open, reads])

  return {
    held: mine,
    busy,
    set,
    reread: () => setRound((n) => n + 1),
  }
}

/** A list read in a few at a time, each settled on its own, so one slow item can't hold the rest. */
export async function readEach<T, R>(
  items: T[],
  read: (item: T) => Promise<R>,
  each = 4,
): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += each) {
    const reads = await Promise.allSettled(items.slice(i, i + each).map(read))
    for (const r of reads) if (r.status === "fulfilled") out.push(r.value)
  }
  return out
}
