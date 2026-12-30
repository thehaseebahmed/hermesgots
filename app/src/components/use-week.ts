/** The week ahead as a clock Usage is read by: the hour picked, dragged or played. */
import { useEffect, useRef, useState } from "react"

import { AHEAD_MS } from "@/lib/provider-usage"

export const HOUR = 3_600_000
export const HOURS = AHEAD_MS / HOUR
/** How fast Play goes: the week in seven seconds, a day in each. */
const MS_PER_HOUR = 1000 / 24

/** Where a moment of the week falls across it, as a CSS percentage. */
export const placeOf = (time: number, now: number) => `${((time - now) / AHEAD_MS) * 100}%`

/** The midnights in the week ahead. */
export function midnights(now: number): number[] {
  const first = new Date(now).setHours(24, 0, 0, 0)
  return Array.from({ length: 7 }, (_, i) => first + i * 24 * HOUR)
}

export interface Week {
  now: number
  at: number
  /** Hours from now to the moment picked. */
  hour: number
  playing: boolean
  play: () => void
  go: (hour: number) => void
}

export function useWeek(now: number, at: number, onAt: (at: number) => void): Week {
  const [playing, setPlaying] = useState(false)
  const hour = Math.round((at - now) / HOUR)
  const from = useRef(hour)
  useEffect(() => {
    if (!playing) return
    const began = performance.now()
    let frame = requestAnimationFrame(function step(time) {
      const next = Math.min(HOURS, from.current + Math.floor((time - began) / MS_PER_HOUR))
      onAt(now + next * HOUR)
      if (next < HOURS) frame = requestAnimationFrame(step)
      else setPlaying(false)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing, now, onAt])
  const play = () => {
    from.current = hour >= HOURS ? 0 : hour
    setPlaying(!playing)
  }
  const go = (to: number) => {
    setPlaying(false)
    onAt(now + to * HOUR)
  }
  return { now, at, hour, playing, play, go }
}
