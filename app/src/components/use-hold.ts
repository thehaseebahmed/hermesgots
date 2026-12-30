import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react"

import { HOLD_MS, HOLD_SLOP_PX } from "@/lib/press-hold"

/**
 * A held message: a finger that rests `HOLD_MS` without drifting, a right-click, or the keyboard's
 * menu key. Answers the handlers to spread on the element; with no `onHold`, none. `onHold` hears
 * which it was: only a finger's hold is followed by the click its lift makes.
 */
export function useHold(onHold?: (by: "touch" | "menu") => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const start = useRef<{ x: number; y: number }>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  if (!onHold) return {}
  const clear = () => {
    clearTimeout(timer.current)
    start.current = undefined
  }
  return {
    tabIndex: 0,
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType !== "touch") return
      start.current = { x: e.clientX, y: e.clientY }
      clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        start.current = undefined
        onHold("touch")
      }, HOLD_MS)
    },
    onPointerMove: (e: PointerEvent) => {
      const from = start.current
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > HOLD_SLOP_PX) clear()
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onContextMenu: (e: { preventDefault: () => void }) => {
      e.preventDefault()
      clear()
      onHold("menu")
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault()
        onHold("menu")
      }
    },
  }
}
