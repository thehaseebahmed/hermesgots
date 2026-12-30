/**
 * How the phone's Bubble is drawn over other apps: its size, which the person sets by a corner in
 * Settings' Resize, and how much of the app behind shows through its disc. The phone keeps it
 * (`BubbleConfig.frame`, whose numbers these are) and builds the mark and the take's pill by it.
 */

export interface BubbleFrame {
  /** The mark's size against its own 52 dp, `MIN_BUBBLE_SIZE` to `MAX_BUBBLE_SIZE`. */
  size: number
  /** 0, the disc as it has always been drawn, to `MAX_BUBBLE_TRANSPARENCY`. */
  transparency: number
}

/** The mark at a size of 1: 52 dp across, a circle. */
export const BUBBLE_MARK = 52
/** No smaller than a 44 px target, the smallest a thumb is promised. */
const MIN_BUBBLE_SIZE = 0.85
/** No larger than leaves the take's 252 dp pill, grown with it, inside a 360 dp phone. */
export const MAX_BUBBLE_SIZE = 1.3
export const MAX_BUBBLE_TRANSPARENCY = 0.8

const START_BUBBLE_FRAME: BubbleFrame = { size: 1, transparency: 0 }

export const heldBubbleSize = (size: number) =>
  Math.min(MAX_BUBBLE_SIZE, Math.max(MIN_BUBBLE_SIZE, size))

/** A frame the phone sent, read forgivingly: what it can't say is the start frame. */
export function bubbleFrameOf(raw: unknown): BubbleFrame {
  const block = (raw ?? {}) as { size?: unknown; transparency?: unknown }
  const size =
    typeof block.size === "number" && Number.isFinite(block.size)
      ? block.size
      : START_BUBBLE_FRAME.size
  const fade =
    typeof block.transparency === "number" && Number.isFinite(block.transparency)
      ? block.transparency
      : START_BUBBLE_FRAME.transparency
  return {
    size: heldBubbleSize(size),
    transparency: Math.min(MAX_BUBBLE_TRANSPARENCY, Math.max(0, fade)),
  }
}

/**
 * The size after a corner of the mark moved (`dx`, `dy`) out of it from where it stood at `size`.
 * The mark grows about its bottom centre, as the preview draws it: its width changes by twice the
 * move across; whichever way the corner went further sets the size.
 */
export function bubbleSizeAfter(size: number, dx: number, dy: number) {
  const across = (2 * dx) / (BUBBLE_MARK * size)
  const up = -dy / (BUBBLE_MARK * size)
  return heldBubbleSize(size * (1 + (Math.abs(across) >= Math.abs(up) ? across : up)))
}
