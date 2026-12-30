/** Reading and driving a bot's phone through its host (see `phone.ts`). */
import { useEffect, useRef, useState } from "react"

import {
  PHONE_FRAME_MS,
  PHONE_RETRY_MS,
  PHONE_STATE_MS,
  READ_TIMEOUT_MS,
  WRITE_TIMEOUT_MS,
} from "@/lib/freshness"
import {
  phoneFrame,
  phoneRecord,
  withSizes,
  type PhoneAction,
  type PhoneFrame,
  type PhoneRecord,
} from "@/lib/phone"
import { pluginCall, PluginRefused, type HostConnection } from "@/lib/plugin-info"
import { words } from "@/lib/profile-words"

const write = (host: HostConnection, path: string, body: object) =>
  pluginCall(host, path, { body, signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) })

export const readPhone = async (host: HostConnection, signal?: AbortSignal) =>
  phoneRecord(await pluginCall(host, "/phone", { signal }))

/** Starts pairing: the host registers with the phone and waits for the owner to approve there. */
export const pairPhone = async (host: HostConnection, url: string) =>
  phoneRecord(await write(host, "/phone", { url }))

export const unpairPhone = async (host: HostConnection) =>
  phoneRecord(await write(host, "/phone/unpair", {}))

/** Takes the phone over, or gives it back, which sends on every chat that was waiting for it. */
export const holdPhone = (host: HostConnection, held: boolean) =>
  write(host, "/phone/control", { control: held ? "human" : "bot" })

export const sendPhone = (host: HostConnection, action: PhoneAction, frame: PhoneFrame) =>
  write(host, "/phone/input", { action: withSizes(action, frame) })

/** DroidPod's own Take Control page, for the apps it keeps from bots. */
export const phoneOwnerLink = async (host: HostConnection) => {
  const body = (await write(host, "/phone/owner", {})) as { url?: unknown } | undefined
  if (typeof body?.url !== "string") throw new Error("The phone didn’t offer Take Control.")
  return body.url
}

const keyOf = (host: HostConnection | undefined) => (host ? `${host.baseUrl}\n${host.apiKey}` : "")

/** The bot's phone, read while the page that shows it is in front of you; faster while pairing. */
export function usePhone(host: HostConnection | undefined, name: string) {
  const key = keyOf(host)
  const [round, setRound] = useState(0)
  const [state, setState] = useState<{ key: string; record?: PhoneRecord; failed?: string }>()
  const mine = state?.key === key ? state : undefined
  const pairing = mine?.record?.status === "pairing"
  useEffect(() => {
    if (!host || !key) return
    const controller = new AbortController()
    const read = () => {
      if (document.visibilityState !== "visible") return
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
      readPhone(host, signal).then(
        (record) => !controller.signal.aborted && setState({ key, record }),
        (error: unknown) => {
          if (controller.signal.aborted) return
          setState((held) => ({
            key,
            record: held?.key === key ? held.record : undefined,
            failed: words(error, `Couldn’t read ${name}’s phone.`),
          }))
        },
      )
    }
    read()
    const timer = setInterval(read, pairing ? PHONE_RETRY_MS : PHONE_STATE_MS)
    document.addEventListener("visibilitychange", read)
    return () => {
      controller.abort()
      clearInterval(timer)
      document.removeEventListener("visibilitychange", read)
    }
    // The connection is what the answer belongs to; a retry is `round`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, round, pairing])
  return {
    record: mine?.record,
    failed: mine?.failed,
    again: () => setRound((n) => n + 1),
    keep: (record: PhoneRecord) => setState({ key, record }),
  }
}

/**
 * The phone's screen as it looks now. The next picture is asked for once the last has landed, so a
 * slow link draws fewer of them rather than queueing them up, and none are asked for while the app
 * is hidden.
 */
export function usePhoneFrame(host: HostConnection | undefined) {
  const key = keyOf(host)
  const [state, setState] = useState<{
    key: string
    frame?: PhoneFrame
    failed?: string
    gone?: boolean
  }>()
  const mine = state?.key === key ? state : undefined
  const wake = useRef<() => void>(() => undefined)
  useEffect(() => {
    if (!host || !key) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let reading = false
    let asked = false
    let frame: PhoneFrame | undefined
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
      let next = PHONE_FRAME_MS
      try {
        const seen = frame ? `?seen=${frame.frame}` : ""
        const found = phoneFrame(
          await pluginCall(host, `/phone/frame${seen}`, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
          }),
        )
        if (controller.signal.aborted) return
        if (!found) throw new Error("The phone couldn’t be drawn.")
        frame = { ...found, image: found.image ?? frame?.image }
        setState({ key, frame })
      } catch (error) {
        if (controller.signal.aborted) return
        const gone = error instanceof PluginRefused && error.code === "not_paired"
        setState({ key, frame, gone, failed: words(error, "The phone couldn’t be drawn.") })
        if (gone) return
        next = PHONE_RETRY_MS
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
