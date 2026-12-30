/** Per-bot Places, synced with the host and seeded from the legacy local arrangement. */
import { useEffect, useState, useSyncExternalStore } from "react"
import { useLiveQuery } from "dexie-react-hooks"

import { getSettings, saveBotPlaceOrder, saveSettings } from "@/lib/device-settings"
import { normalizePlaceOrder, type PlaceId } from "@/lib/place-order"
import { normalizePinCount, QUICK_PLACES } from "@/lib/places-navigation"
import { readSyncServer, subscribeSyncServer } from "@/lib/link-host"
import { localEntry } from "@/lib/place-order-sync"
import { syncNow } from "@/lib/sync"
import { tell } from "@/lib/tell"

interface PlaceSnapshot {
  botId: string
  group: string | undefined
  clock: number
  pinCount: number
  order: PlaceId[]
}

/**
 * The last Places and More each hub read, kept above the screens. Lineup and a bot's own screens are
 * two routes, so a move between them mounts a new hub whose live query answers a beat later: until
 * then it drew the default order and More folded, and the sidebar shut and opened again.
 */
const lastPlaces = new Map<string, PlaceSnapshot>()
const lastMore: { open?: boolean } = {}

export function usePlaceOrder(botId: string) {
  const group = useSyncExternalStore(subscribeSyncServer, readSyncServer)?.group
  const read = useLiveQuery(async (): Promise<PlaceSnapshot> => {
    const settings = await getSettings()
    const entry = localEntry(settings, botId, group)
    return {
      botId,
      group,
      clock: entry?.at ?? 0,
      pinCount: entry?.value?.pinCount ?? QUICK_PLACES,
      order: normalizePlaceOrder(entry?.value?.order),
    }
  }, [botId, group])
  const placeKey = `${botId}\n${group ?? ""}`
  useEffect(() => {
    if (read) lastPlaces.set(`${read.botId}\n${read.group ?? ""}`, read)
  }, [read])
  const snapshot = read?.botId === botId && read.group === group ? read : lastPlaces.get(placeKey)
  const stored = snapshot?.botId === botId && snapshot.group === group ? snapshot : undefined
  const [optimistic, setOptimistic] = useState<{
    botId: string
    group?: string
    order: PlaceId[]
    pinCount: number
    clock?: number
  }>()
  const pending = optimistic?.botId === botId && optimistic.group === group ? optimistic : undefined
  useEffect(() => {
    if (
      !pending ||
      !stored ||
      (!(pending.clock !== undefined && stored.clock >= pending.clock) &&
        (stored.pinCount !== pending.pinCount ||
          !stored.order.every((id, i) => id === pending.order[i])))
    )
      return
    // Dexie has caught up with this optimistic write. A subsequent write may already be queued.
    let active = true
    queueMicrotask(() => {
      if (active) setOptimistic((current) => (current === pending ? undefined : current))
    })
    return () => {
      active = false
    }
  }, [pending, stored])
  const save = (next: readonly PlaceId[], pinCount: number) => {
    const change = {
      botId,
      group,
      order: normalizePlaceOrder(next),
      pinCount: normalizePinCount(pinCount),
    }
    setOptimistic(change)
    void saveBotPlaceOrder(botId, change.order, change.pinCount)
      .then((clock) => {
        setOptimistic((current) => (current === change ? { ...change, clock } : current))
        void syncNow()
      })
      .catch(() => {
        setOptimistic((current) => (current === change ? undefined : current))
        tell.error("Couldn't save Places on this device.")
      })
  }
  return [
    pending?.order ?? stored?.order ?? normalizePlaceOrder(undefined),
    save,
    pending?.pinCount ?? stored?.pinCount ?? QUICK_PLACES,
  ] as const
}

/** One device-wide browsing preference, independent of bot and of the edit session. */
export function useWidePlacesMore() {
  const read = useLiveQuery(async () => (await getSettings()).widePlacesMoreOpen === true)
  useEffect(() => {
    if (read !== undefined) lastMore.open = read
  }, [read])
  const stored = read ?? lastMore.open
  const [optimistic, setOptimistic] = useState<{ open: boolean; saved: boolean }>()
  useEffect(() => {
    if (!optimistic?.saved || stored !== optimistic.open) return
    let active = true
    queueMicrotask(() => {
      if (active) setOptimistic((current) => (current === optimistic ? undefined : current))
    })
    return () => {
      active = false
    }
  }, [optimistic, stored])
  const save = (open: boolean) => {
    const change = { open, saved: false }
    setOptimistic(change)
    void saveSettings({ widePlacesMoreOpen: open }).then(
      () => setOptimistic((current) => (current === change ? { open, saved: true } : current)),
      () => {
        setOptimistic((current) => (current === change ? undefined : current))
        tell.error("Couldn't save More on this device.")
      },
    )
  }
  return [optimistic?.open ?? stored ?? false, save] as const
}
