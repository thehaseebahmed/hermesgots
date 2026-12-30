/**
 * A take's level and clock, as the composer's voice bar and the Mac app's compact overlay draw them.
 * Kept apart from the composer so the overlay's window loads neither.
 */
import { useEffect, useState } from "react"

import { elapsedClock } from "@/lib/clock"
import { BARS } from "@/chat-next/mic-levels"

const FLAT = Array<number>(BARS).fill(0)

/** How long a take has run, ticking four times a second; `still` in a picture of one. */
export function Elapsed({ since, still = false }: { since: number; still?: boolean }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (still) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [still])
  return (
    <span className="w-10 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
      {elapsedClock(now - since)}
    </span>
  )
}

/** A take's level as its newest `bars` readings, newest last; flat before the mic answers. */
export function Meter({ levels = FLAT, bars = BARS }: { levels?: number[]; bars?: number }) {
  return levels
    .slice(-bars)
    .map((level, index) => (
      <span
        key={index}
        className="w-[3px] shrink-0 rounded-full bg-foreground transition-[height] duration-75"
        style={{ height: `${4 + level * 20}px` }}
      />
    ))
}
