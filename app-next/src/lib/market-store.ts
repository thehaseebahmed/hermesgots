/**
 * What each host's marketplace last answered, held while the app runs, so going back to a shelf, or
 * from Lineup into one bot's page and out again, draws at once and is read again behind it.
 */
import { useCallback, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react"

import type { MarketItem, MarketTab, Shelf } from "@/components/market-item"
import type { MarketAdded, MarketHome, MarketJob } from "@/lib/market-host"
import type { HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"

export interface MarketHeld {
  homes: Partial<Record<MarketTab, MarketHome>>
  shelves: Record<string, Shelf>
  /** Listings read in full, by id. */
  pages: Record<string, MarketItem>
  found: Record<string, MarketItem[]>
  added?: MarketAdded
  /** In-flight Canvas starts stay reserved until their own POST has answered. */
  starting?: readonly string[]
  jobsAt?: number
  itemsAt?: number
  /** Why what the bot has couldn't be read. */
  missed?: string
  /** Whether a live jobs read failed, leaving only last known progress. */
  jobsMissed?: boolean
  /** The tabs the host can fill, or that it can't be reached or is too old to; unset until it says. */
  can?: MarketTab[] | "away" | "old"
}

const EMPTY: MarketHeld = { homes: {}, shelves: {}, pages: {}, found: {} }
/** Never reuse one credential's installed items/jobs when the same URL is relinked. In memory only. */
export const marketKey = (host: HostConnection) => JSON.stringify([host.baseUrl, host.apiKey])
let sequence = 0
export const nextMarketRead = () => ++sequence
let byHost: ReadonlyMap<string, MarketHeld> = new Map()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const marketHeld = (host: string) => byHost.get(host) ?? EMPTY

export function keepMarket(host: string, change: (was: MarketHeld) => Partial<MarketHeld>) {
  const was = marketHeld(host)
  byHost = new Map(byHost).set(host, { ...was, ...change(was) })
  for (const listener of listeners) listener()
}

/** A wake, poll or write can answer out of order. An inventory and a jobs read refresh different
 * things; neither may roll a newer answer back, or clear a start whose POST is still in flight. */
export function marketSnapshot(
  was: MarketHeld,
  at: number,
  jobs: MarketJob[],
  items?: MarketAdded["items"],
): Partial<MarketHeld> {
  const freshJobs = at >= (was.jobsAt ?? 0)
  const freshItems = items !== undefined && at >= (was.itemsAt ?? 0)
  const pending = was.starting ?? []
  const before = was.added?.jobs ?? []
  return {
    added: {
      items: freshItems ? items : (was.added?.items ?? []),
      jobs: !freshJobs
        ? before
        : !pending.length
          ? jobs
          : [
              ...before.filter((job) => pending.includes(job.id)),
              ...jobs.filter((job) => !pending.includes(job.id)),
            ],
    },
    ...(freshJobs && { jobsAt: at, jobsMissed: false }),
    ...(freshItems && { itemsAt: at, missed: undefined }),
  }
}

/** What each host's marketplace has answered, by its address. */
export function useMarkets(): (host: string) => MarketHeld {
  const all = useSyncExternalStore(subscribe, () => byHost)
  return (host) => all.get(host) ?? EMPTY
}

/** A listing as any answer so far has it, which draws a page's head before the page is read. */
export function listingIn(held: MarketHeld, id: string): MarketItem | undefined {
  const lists = [
    ...Object.values(held.homes).flatMap((home) => [
      home.covers,
      ...home.shelves.map((shelf) => shelf.items),
    ]),
    ...Object.values(held.shelves).map((shelf) => shelf.items),
    ...Object.values(held.found),
    held.added?.items ?? [],
  ]
  for (const list of lists) {
    const found = list.find((item) => item.id === id)
    if (found) return found
  }
  return undefined
}

/**
 * Asks once for each `key`, and again on `again`; the answer goes into the store. Answers what the
 * host said when it couldn't, for the key it was asked for.
 */
export function useAsk(
  key: string | undefined,
  ask: (signal: AbortSignal) => Promise<void>,
  fallback: string,
) {
  const [round, setRound] = useState(0)
  const [failed, setFailed] = useState<{ key: string; round: number; said: string }>()
  const start = useEffectEvent(ask)
  useEffect(() => {
    if (!key) return
    const stop = new AbortController()
    start(stop.signal).catch((error: unknown) => {
      if (!stop.signal.aborted) setFailed({ key, round, said: words(error, fallback) })
    })
    return () => stop.abort()
  }, [key, round, fallback])
  return {
    failed: key && failed?.key === key && failed.round === round ? failed.said : undefined,
    again: useCallback(() => setRound((n) => n + 1), []),
  }
}
