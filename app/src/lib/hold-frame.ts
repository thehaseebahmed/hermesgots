/**
 * How a look of the Mac app's overlay is drawn: the zoom of its page, which the person sets by a
 * corner, and how much of the app behind shows through its card. The shell keeps one for each look
 * (`src-tauri/dictation/src/overlay.rs`, whose numbers these are) and draws the overlay's window by
 * it; Settings' Resize edits it.
 */
import type { HoldLook } from "@/lib/desktop-dictation"
import { DICTATION_FOOTER_INSET, duneFit, duneLayout } from "@/lib/dune-layout"

export interface HoldFrame {
  /** The page's zoom, `MIN_ZOOM` to `MAX_ZOOM`. */
  zoom: number
  /** 0, a solid card, to `MAX_TRANSPARENCY`. */
  transparency: number
}

export type HoldFrames = Record<HoldLook, HoldFrame>

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 1
export const MAX_TRANSPARENCY = 0.8

export const START_FRAME: HoldFrame = { zoom: 0.375, transparency: 0 }
export const START_FRAMES: HoldFrames = { dune: START_FRAME, compact: START_FRAME }

/**
 * Each look's card at its full size, in CSS pixels: what the overlay is drawn by and Resize measures
 * its corners from. The Dune view's height is its layout's own at that width.
 */
export const HOLD_CARD: Record<HoldLook, { width: number; height: number; radius: number }> = {
  dune: { width: 448, height: duneHeight(448), radius: 26 },
  compact: { width: 256, height: 48, radius: 24 },
}

/**
 * How far Resize's preview shrinks in a stage `width` wide, so the largest card at its full size
 * leaves `room` on each side. The room holds the corners' touch targets, which don't shrink.
 */
export function stageFit(width: number, room: number) {
  return width ? Math.min(1, (width - 2 * room) / HOLD_CARD.dune.width) : 1
}

function duneHeight(width: number) {
  const { s, w } = duneFit(width, { gutter: 0, fill: true })
  return duneLayout(s, w, DICTATION_FOOTER_INSET).h
}

export const heldZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))

/**
 * The zoom after a card's top right corner moved (`dx`, `dy`) from where it stood at `zoom`. The card
 * grows about its bottom centre, so its width changes by twice the move across; whichever way the
 * corner went further, as a share of the card, sets the size, as a corner of the overlay itself does.
 */
export function zoomAfter(look: HoldLook, zoom: number, dx: number, dy: number) {
  const { width, height } = HOLD_CARD[look]
  const across = (2 * dx) / (width * zoom)
  const up = -dy / (height * zoom)
  return heldZoom(zoom * (1 + (Math.abs(across) >= Math.abs(up) ? across : up)))
}
