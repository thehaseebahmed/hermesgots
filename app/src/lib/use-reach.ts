/**
 * The hooks a screen reads the reach through (`reach.ts`): whether its host can be asked at all, and
 * whether this device has a network at all.
 */
import { useSyncExternalStore } from "react"

import { deviceIsOnline, reachFor, subscribeReach, type Reach } from "@/lib/reach"

/** What a read of this host would find, re-read when the device's network or the host's answer moves. */
export function useReach(host: { baseUrl: string } | undefined): Reach {
  return useSyncExternalStore(
    subscribeReach,
    () => (host ? reachFor(host) : "online"),
    () => "online" as Reach,
  )
}

/** Whether this device has a network at all, as the browser says it. */
export const useOnline = () => useSyncExternalStore(subscribeReach, deviceIsOnline, () => true)
