/**
 * A mouse that has come to rest on something, for what a hover shows. A pointer on its way past
 * opens nothing, and one that strays off for a moment closes nothing.
 */
import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from "react"

/** How long the mouse holds still before it counts as resting. */
export const REST_MS = 300
/** How long it may be gone before what it opened closes. */
export const GONE_MS = 500

export function useMouseRest(enabled: boolean) {
  const [rested, setRested] = useState(false)
  const timer = useRef<number>(undefined)
  // What the reader has just pressed stays shut under a mouse that hasn't left it.
  const pressed = useRef(false)
  const resting = enabled && rested
  const after = (ms: number, next: boolean) => {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setRested(next), ms)
  }
  const dismiss = () => {
    window.clearTimeout(timer.current)
    pressed.current = true
    setRested(false)
  }
  const escape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== "Escape") return
    e.preventDefault()
    e.stopPropagation()
    dismiss()
  })
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    if (!resting) return
    const key = (e: KeyboardEvent) => escape(e)
    document.addEventListener("keydown", key, true)
    return () => document.removeEventListener("keydown", key, true)
  }, [resting])
  return {
    resting,
    dismiss,
    /** For the element that holds both what is rested on and what that shows. */
    area: {
      onPointerEnter: () => {
        pressed.current = false
      },
      onPointerMove: (e: PointerEvent) => {
        if (!enabled || pressed.current || e.pointerType !== "mouse" || e.buttons) return
        if (resting) window.clearTimeout(timer.current)
        else after(REST_MS, true)
      },
      onPointerLeave: () => {
        pressed.current = false
        if (resting) after(GONE_MS, false)
        else window.clearTimeout(timer.current)
      },
    },
  }
}
