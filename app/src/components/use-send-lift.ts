import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from "react"

import { claimPress, liftRow } from "@/lib/send-lift"

/** One of the reader's own messages in a log: its row's id, as `data-row` carries it, and its words. */
export interface SentRow {
  id: string
  words: string
}

/** Lifts a message out of the box as the send that was just pressed draws its row (`send-lift.ts`). */
export function useSendLift({
  chat,
  log,
  sent,
  toEnd,
}: {
  /** The chat the box sends to, as `keepPress` was told it: row ids repeat from one to the next. */
  chat: unknown
  log: RefObject<HTMLElement | null>
  sent: readonly SentRow[]
  /** Brings the log to its end, where it keeps more than its scroller's place. */
  toEnd?: () => void
}) {
  const seen = useRef<{ chat: unknown; ids: ReadonlySet<string> }>(undefined)
  const scrollToEnd = () => {
    const scroller = log.current?.closest("main")
    if (scroller) scroller.scrollTop = scroller.scrollHeight
  }
  const bringToEnd = useEffectEvent(toEnd ?? scrollToEnd)
  useLayoutEffect(() => {
    const last = seen.current
    const had = last && last.chat === chat ? last.ids : new Set<string>()
    seen.current = { chat, ids: new Set(sent.map((one) => one.id)) }
    for (const { id, words } of sent.toReversed()) {
      if (had.has(id)) continue
      const from = claimPress(chat, words)
      const row = log.current?.querySelector(`[data-row=${JSON.stringify(id)}]`)?.firstElementChild
      if (from && row && log.current) liftRow({ log: log.current, row, from, toEnd: bringToEnd })
    }
  }, [chat, log, sent])
}
