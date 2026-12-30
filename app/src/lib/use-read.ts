/**
 * A read of the bot's host for a page, made again when `key` changes or `again` is called.
 */
import { useEffect, useEffectEvent, useState } from "react"

import { READ_TIMEOUT_MS } from "@/lib/freshness"
import { words } from "@/lib/profile-words"

export type Read<T> =
  { state: "reading" } | { state: "failed"; said: string } | { state: "read"; value: T }

/**
 * One read, made again when `key` changes or `again` is called. Each answer is kept with the key and
 * round that asked for it, so an older answer, or another key's, never shows as this one.
 */
export function useRead<T>(
  read: (signal: AbortSignal) => Promise<T>,
  fallback: string,
  key: string,
) {
  const [round, setRound] = useState(0)
  const [answer, setAnswer] = useState<{ key: string; round: number; read: Read<T> }>()
  const start = useEffectEvent(read)
  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(READ_TIMEOUT_MS)])
    start(signal).then(
      (value) =>
        !controller.signal.aborted && setAnswer({ key, round, read: { state: "read", value } }),
      (error: unknown) =>
        !controller.signal.aborted &&
        setAnswer({ key, round, read: { state: "failed", said: words(error, fallback) } }),
    )
    return () => controller.abort()
  }, [round, key, fallback])
  const now: Read<T> =
    answer?.key === key && answer.round === round ? answer.read : { state: "reading" }
  return {
    read: now,
    again: () => setRound((n) => n + 1),
    keep: (value: T) => setAnswer({ key, round, read: { state: "read", value } }),
  }
}
