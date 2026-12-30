/**
 * Base UI's open state for the app's overlays. A layer stays mounted through `Presence` while it
 * leaves, so the layer's open state also follows the closing context, and every dismissal request
 * goes through Base UI's `onOpenChange`.
 */
import {
  createContext,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type UIEvent,
} from "react"

import { registerOverlay } from "@/lib/overlay-back"
import { useClosing } from "@/lib/motion"

/**
 * The DOM frame a modal's Portal covers: a sheet's host div, outside its own popup. A dialog rendered
 * inside a sheet portals here so its backdrop dims the whole frame, header included.
 */
export const OverlayFrameContext = createContext<HTMLElement | null>(null)

export function useOverlayLayer(open: boolean, close: () => void) {
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  })
  useEffect(() => {
    if (!open) return
    const layer = registerOverlay(() => closeRef.current())
    return () => layer.detach()
  }, [open])
}

export function useOverlayOpen(onClose?: () => void) {
  const closing = useClosing()
  const [dismissed, setDismissed] = useState(false)
  const dismissedRef = useRef(false)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  const open = !closing && !dismissed
  const dismiss = useCallback(() => {
    if (dismissedRef.current) return
    dismissedRef.current = true
    setDismissed(true)
    onCloseRef.current?.()
  }, [])
  useOverlayLayer(open, dismiss)
  const onOpenChange = useCallback(
    (next: boolean) => {
      if (next) return
      dismiss()
    },
    [dismiss],
  )
  return { open, closing: closing || dismissed, onOpenChange }
}

function stayAtTop(layer: HTMLElement) {
  layer.scrollTop = 0
  layer.scrollLeft = 0
}

/**
 * Props for an overlay's full-screen layer, which is a scroll container only so a scroll gesture
 * stops at it. Its sheet rises from below its edge, and the browser scrolls the layer to show a
 * control focused there while it rises — the sheet opening focuses its first control — so the sheet
 * jumped up past its place and sank back. The layer is put back before that frame is painted.
 */
export const STILL_LAYER = {
  onFocus: (event: FocusEvent<HTMLElement>) => {
    const layer = event.currentTarget
    queueMicrotask(() => stayAtTop(layer))
  },
  onScroll: (event: UIEvent<HTMLElement>) => stayAtTop(event.currentTarget),
}
