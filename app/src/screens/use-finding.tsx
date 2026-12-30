/**
 * A chat opened from Search: the words it was opened at, which of the messages holding them is stood
 * on, and the bar over the box that steps through them and puts them out.
 */
import { useMemo, useState } from "react"

import type { Finding } from "@/components/chat-log"
import { FoundBar } from "@/components/found-bar"
import { wordsOf } from "@/lib/search"

const NONE = { of: 0, looking: true }

export function useFinding(find: string | undefined, chat: string) {
  const key = `${chat}\n${find ?? ""}`
  const [held, setHeld] = useState({ key, back: 0, over: false, found: NONE })
  if (held.key !== key) setHeld({ key, back: 0, over: false, found: NONE })
  const { back, over, found } = held
  const words = useMemo(() => wordsOf(find ?? ""), [find])
  const on = words.length > 0 && !over
  const log = useMemo<Finding | undefined>(
    () =>
      on
        ? {
            words,
            back,
            onFound: (now) => setHeld((was) => ({ ...was, found: now })),
          }
        : undefined,
    [on, words, back],
  )
  const { of, looking } = found
  const bar =
    log && find && (of > 0 || looking) ? (
      <div className="px-4">
        <FoundBar
          words={find}
          at={of - 1 - back}
          of={of}
          looking={looking}
          onStep={(by) => setHeld((was) => ({ ...was, back: (back - by + of) % of }))}
          onClose={() => setHeld((was) => ({ ...was, over: true }))}
        />
      </div>
    ) : null
  return { log, bar }
}
