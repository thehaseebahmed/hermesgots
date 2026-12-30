/** Reading and driving a bot's tabs in your own Chrome through its host (see `browse.ts`). */
import { useEffect, useRef, useState } from "react"

import {
  browseField,
  browseFrame,
  browseRecord,
  type BrowseAction,
  type BrowseFrame,
  type BrowseMode,
  type BrowseRecord,
} from "@/lib/browse"
import {
  BROWSE_FRAME_MS,
  BROWSE_OPENING_MS,
  BROWSE_RETRY_MS,
  BROWSE_TABS_MS,
  READ_TIMEOUT_MS,
  WRITE_TIMEOUT_MS,
} from "@/lib/freshness"
import { pluginCall, PluginRefused, type HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"

const write = (host: HostConnection, path: string, body: object) =>
  pluginCall(host, path, { body, signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) })

export const readBrowse = async (host: HostConnection, signal?: AbortSignal) =>
  browseRecord(await pluginCall(host, "/browse", { signal }))

export const writeBrowseMode = async (host: HostConnection, mode: BrowseMode) =>
  browseRecord(await write(host, "/browse", { mode }))

export const closeBrowseTab = (host: HostConnection, tab: number) =>
  write(host, "/browse/close", { tab })

/** Takes a tab over, or gives it back, which sends on every chat that was waiting for it. */
export const holdBrowseTab = (host: HostConnection, tab: number, held: boolean) =>
  write(host, "/browse/control", { tab, control: held ? "human" : "bot" })

export const sendBrowse = async (host: HostConnection, tab: number, action: BrowseAction) =>
  browseField(await write(host, "/browse/input", { tab, action }))

const keyOf = (host: HostConnection | undefined) => (host ? `${host.baseUrl}\n${host.apiKey}` : "")

/** The bot's open tabs, read while the page that lists them is in front of you. */
export function useBrowse(host: HostConnection | undefined, on: boolean, name: string) {
  const key = on ? keyOf(host) : ""
  const [round, setRound] = useState(0)
  const [state, setState] = useState<{ key: string; record?: BrowseRecord; failed?: string }>()
  const mine = state?.key === key ? state : undefined
  useEffect(() => {
    if (!host || !key) return
    const controller = new AbortController()
    const read = () => {
      if (document.visibilityState !== "visible") return
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
      readBrowse(host, signal).then(
        (record) => !controller.signal.aborted && setState({ key, record }),
        (error: unknown) => {
          if (controller.signal.aborted) return
          setState((held) => ({
            key,
            record: held?.key === key ? held.record : undefined,
            failed: words(error, `Couldn’t read ${name}’s tabs.`),
          }))
        },
      )
    }
    read()
    const timer = setInterval(read, BROWSE_TABS_MS)
    document.addEventListener("visibilitychange", read)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener("visibilitychange", read)
    }
    // The connection is what the answer belongs to; a retry is `round`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round])
  return {
    record: mine?.record,
    failed: mine?.failed,
    again: () => setRound((n) => n + 1),
    keep: (record: BrowseRecord) => setState({ key, record }),
  }
}

/** A tab by its number, or the one a chat is at work in, which the host keeps (plugin 0.178+). */
export type FrameOf = { tab: number } | { chat: string }

/**
 * One tab as it looks now. The next picture is asked for once the last has landed, so a slow link
 * draws fewer of them rather than queueing them up, and none are asked for while the app is hidden.
 */
export function useBrowseFrame(host: HostConnection | undefined, of: FrameOf | undefined) {
  const where = !of ? "" : "tab" in of ? `tab=${of.tab}` : `chat=${encodeURIComponent(of.chat)}`
  const key = where && `${keyOf(host)}\n${where}`
  const [state, setState] = useState<{
    key: string
    frame?: BrowseFrame
    failed?: string
    gone?: boolean
  }>()
  const mine = state?.key === key ? state : undefined
  const wake = useRef<() => void>(() => undefined)
  useEffect(() => {
    if (!host || !where) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let reading = false
    let asked = false
    let frame: BrowseFrame | undefined
    const byTab = where.startsWith("tab=")
    const later = (ms: number) => {
      clearTimeout(timer)
      timer = setTimeout(() => void read(), ms)
    }
    const read = async () => {
      if (controller.signal.aborted || document.visibilityState !== "visible") return
      if (reading) {
        asked = true
        return
      }
      reading = true
      let next = BROWSE_FRAME_MS
      try {
        const seen = frame ? `&seen=${frame.frame}` : ""
        const found = browseFrame(
          await pluginCall(host, `/browse/frame?${where}${seen}`, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
          }),
        )
        if (controller.signal.aborted) return
        if (!found) throw new Error("The page couldn’t be drawn.")
        frame = { ...found, image: found.image ?? frame?.image }
        setState({ key, frame })
      } catch (error) {
        if (controller.signal.aborted) return
        const gone = error instanceof PluginRefused && error.code === "no_tab"
        setState({ key, frame, gone, failed: words(error, "The page couldn’t be drawn.") })
        // A tab by its number is gone for good; a chat may yet open one.
        if (gone && byTab) return
        next = gone ? BROWSE_OPENING_MS : BROWSE_RETRY_MS
      } finally {
        reading = false
      }
      later(asked ? 0 : next)
      asked = false
    }
    wake.current = () => later(0)
    const seen = () => later(0)
    document.addEventListener("visibilitychange", seen)
    void read()
    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", seen)
      wake.current = () => undefined
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { frame: mine?.frame, failed: mine?.failed, gone: mine?.gone, now: () => wake.current() }
}
