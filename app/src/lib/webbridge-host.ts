/** Reading and writing a bot's WebBridge setting on its host (see `webbridge.ts`). */
import { useEffect, useState } from "react"

import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from "@/lib/freshness"
import { pluginCall, type HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"
import { webBridgeRecord, type WebBridgeChange, type WebBridgeRecord } from "@/lib/webbridge"
import {
  cachedWebBridge,
  deviceWebBridge,
  keepMemoryWebBridge,
  keepWebBridge,
  webBridgeKey,
  type HeldWebBridge,
} from "@/lib/webbridge-cache"

export async function readWebBridge(host: HostConnection, signal?: AbortSignal) {
  return webBridgeRecord(await pluginCall(host, "/webbridge", { signal }))
}

/** Writes only the fields that changed, so a field another device moved stays as it is. */
export async function writeWebBridge(
  host: HostConnection,
  change: WebBridgeChange,
  last?: WebBridgeRecord["status"],
) {
  return webBridgeRecord(
    await pluginCall(host, "/webbridge", {
      body: change,
      signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
    }),
    last,
  )
}

/**
 * The bot's WebBridge settings, drawn from the kept answer at once and read from its host only once
 * the kept answer is older than `WEB_BRIDGE_MS` — or when a retry asks again. Each answer and each
 * write lands here and on this device, so the next visit opens with the settings already in hand.
 */
export function useWebBridge(host: HostConnection, id: string, name: string, enabled = true) {
  const key = enabled ? webBridgeKey(host) : ""
  const storageKey = `webbridge:${id}`
  const [round, setRound] = useState(0)
  const [state, setState] = useState<{
    key: string
    kept?: HeldWebBridge
    answered: boolean
    failed?: boolean
    said?: string
  }>(() => {
    const found = enabled
      ? (cachedWebBridge(key, { trusted: false }) ?? deviceWebBridge(storageKey, host.baseUrl))
      : undefined
    if (found) keepMemoryWebBridge(key, found)
    return { key, kept: found, answered: Boolean(found) }
  })
  const mine = state.key === key ? state : undefined
  // A failed read is said in its banner even where an old copy stands; a kept copy shows until then.
  const shown = enabled
    ? (mine?.kept ??
      cachedWebBridge(key, { trusted: false }) ??
      deviceWebBridge(storageKey, host.baseUrl))
    : undefined
  useEffect(() => {
    if (!enabled) return
    if (shown && !cachedWebBridge(key, { trusted: false })) {
      // A device copy restored on another mount stands in for the memory entry this page lost.
      keepMemoryWebBridge(key, shown)
    }
    // Inside the window the kept answer is the answer, and asking again would put a loader over it.
    if (round === 0 && cachedWebBridge(key)) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
    readWebBridge(host, signal).then(
      (record) => {
        if (controller.signal.aborted) return
        keepWebBridge(key, storageKey, host.baseUrl, record)
        setState({ key, kept: { record, at: Date.now() }, answered: true })
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        setState((now) => ({
          key,
          kept: now.key === key ? now.kept : shown,
          answered: true,
          failed: true,
          said: words(error, `Couldn’t read ${name}’s browser.`),
        }))
      },
    )
    return () => controller.abort()
    // The connection is what the answer belongs to; a retry is `round`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, storageKey, host.baseUrl, round])
  const read = mine?.failed
    ? ({ state: "failed", said: mine.said ?? "Couldn’t read it." } as const)
    : shown
      ? ({ state: "read", value: shown.record } as const)
      : ({ state: "reading" } as const)
  return {
    read,
    again: () => setRound((n) => n + 1),
    keep: (record: WebBridgeRecord) => {
      keepWebBridge(key, storageKey, host.baseUrl, record)
      setState({ key, kept: { record, at: Date.now() }, answered: true })
    },
  }
}
