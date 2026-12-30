/**
 * Where an anchored panel stands beside its button: beside it with a small gap, on the side with
 * the room, kept inside the window, and limited to the height of the side it takes.
 */
import { useEffect, useEffectEvent, useLayoutEffect, useState, type RefObject } from "react"

export interface AnchorPlacement {
  top: number
  left?: number
  right?: number
  maxHeight: number
  up: boolean
}

export interface AnchorOptions {
  /** The edges it lines up with its button: `"end"` lines their right edges up, `"start"` their left. */
  align?: "start" | "end"
  /** The side it opens on when it has the room. */
  side?: "above" | "below"
  /** How far it stands from its button and from the window's edges. */
  gap?: number
  edge?: number
}

const GAP = 6
const EDGE = 8

/** Where a panel sits beside a button whose box is `box`, in a window `wide` by `tall`. */
export function placeAnchored(
  box: { top: number; bottom: number; left: number; right: number } | null | undefined,
  panel: { scrollHeight: number; offsetWidth: number },
  { align = "end", side = "below", gap = GAP, edge = EDGE }: AnchorOptions = {},
): AnchorPlacement {
  const wide = typeof window === "undefined" ? 0 : window.innerWidth
  const tall = typeof window === "undefined" ? 0 : window.innerHeight
  // Without its button, the panel stands where a header's … would.
  const from = box ?? { top: 0, bottom: 56, left: wide - 12, right: wide - 12 }
  const above = from.top - gap - edge
  const below = tall - from.bottom - gap - edge
  const fitsAbove = panel.scrollHeight <= above
  const fitsBelow = panel.scrollHeight <= below
  const up = side === "above" ? fitsAbove || above >= below : !fitsBelow && above > below
  const maxHeight = Math.max(0, up ? above : below)
  const top = up ? from.top - gap - Math.min(panel.scrollHeight, maxHeight) : from.bottom + gap
  const placed: AnchorPlacement = { top, maxHeight, up }
  if (align === "start") {
    const left = Math.min(Math.max(edge, from.left), wide - panel.offsetWidth - edge)
    placed.left = Math.max(edge, left)
  } else {
    const right = Math.min(Math.max(edge, wide - from.right), wide - panel.offsetWidth - edge)
    placed.right = Math.max(edge, right)
  }
  return placed
}

/** Where the panel stands beside its anchor now, measured again when the window moves or scrolls. */
export function useAnchorPlace(
  panel: RefObject<HTMLElement | null>,
  anchor: RefObject<HTMLElement | null> | undefined,
  { align, side, gap, edge }: AnchorOptions = {},
): AnchorPlacement | undefined {
  const [place, setPlace] = useState<AnchorPlacement>()
  useLayoutEffect(() => {
    const place = () => {
      const el = panel.current
      if (!el) return
      setPlace(
        placeAnchored(
          anchor?.current?.getBoundingClientRect(),
          { scrollHeight: el.scrollHeight, offsetWidth: el.offsetWidth },
          { align, side, gap, edge },
        ),
      )
    }
    place()
    window.addEventListener("resize", place)
    window.addEventListener("scroll", place, true)
    // The panel's own content can change height (a font arrives, a row wraps) and the button can
    // move as the page settles, so measure again after the first frame, once the fonts are in, and
    // whenever the panel or the button's row changes size.
    let live = true
    const settle = () => {
      if (live) place()
    }
    const frame = requestAnimationFrame(settle)
    void document.fonts?.ready.then(settle)
    let watch: ResizeObserver | undefined
    if (typeof ResizeObserver !== "undefined") {
      watch = new ResizeObserver(settle)
      if (panel.current) watch.observe(panel.current)
      const button = anchor?.current
      if (button) {
        watch.observe(button)
        if (button.parentElement) watch.observe(button.parentElement)
      }
    }
    return () => {
      live = false
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", place)
      window.removeEventListener("scroll", place, true)
      watch?.disconnect()
    }
  }, [panel, anchor, align, side, gap, edge])
  return place
}

/**
 * Closes a panel on a press outside it or on Escape; its own button is left to the button, which
 * toggles the panel itself. Escape stops at the panel so it closes the menu instead of the page.
 */
export function useAnchoredClose(
  panel: RefObject<HTMLElement | null>,
  anchor: RefObject<HTMLElement | null> | undefined,
  onClose: () => void,
  {
    enabled = true,
    onEscape,
    consumeOutsidePress = false,
    additionalInside,
  }: {
    enabled?: boolean
    onEscape?: () => void
    /** An overlay's outside gesture must not activate a control underneath. */
    consumeOutsidePress?: boolean
    /** A second surface that is interactive while the panel is open. */
    additionalInside?: RefObject<HTMLElement | null>
  } = {},
) {
  const close = useEffectEvent(onClose)
  const escape = useEffectEvent(() => onEscape?.())
  useEffect(() => {
    if (!enabled) return
    const outside = (e: Event) => {
      const area = panel.current
      const at = e.target
      return (
        !!area &&
        at instanceof Node &&
        !area.contains(at) &&
        !anchor?.current?.contains(at) &&
        !additionalInside?.current?.contains(at)
      )
    }
    const consume = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
    }
    const press = (e: PointerEvent) => {
      if (!outside(e)) return
      if (consumeOutsidePress) {
        // Block holds and pointerdown handlers immediately. Keep the overlay mounted through
        // the resulting click: cancelling pointerdown alone does not cancel a browser click.
        consume(e)
      } else {
        close()
      }
    }
    const click = (e: MouseEvent) => {
      if (!outside(e)) return
      if (consumeOutsidePress) consume(e)
      close()
    }
    const contextMenu = (e: MouseEvent) => {
      if (consumeOutsidePress && outside(e)) consume(e)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !panel.current) return
      e.preventDefault()
      e.stopPropagation()
      escape()
      close()
    }
    document.addEventListener("pointerdown", press, true)
    document.addEventListener("click", click, true)
    document.addEventListener("contextmenu", contextMenu, true)
    document.addEventListener("keydown", key, true)
    return () => {
      document.removeEventListener("pointerdown", press, true)
      document.removeEventListener("click", click, true)
      document.removeEventListener("contextmenu", contextMenu, true)
      document.removeEventListener("keydown", key, true)
    }
  }, [panel, anchor, enabled, consumeOutsidePress, additionalInside])
}
