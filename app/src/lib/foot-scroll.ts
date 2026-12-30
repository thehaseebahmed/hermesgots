/**
 * When a list's box steps out of the way: it goes once the reader has scrolled down a little past
 * where they turned, and comes back on a shorter scroll up, at the top, and at the list's end.
 */

/** How far down from the last turn before the box goes. */
export const HIDE_AFTER_PX = 24
/** How far up from the last turn before it comes back: less, so a small flick up brings it. */
export const SHOW_AFTER_PX = 12

export interface FootScroll {
  hidden: boolean
  /** The scroll position last seen. */
  last: number
  /** Where the scroll last changed direction. */
  turn: number
}

export const FOOT_SHOWN: FootScroll = { hidden: false, last: 0, turn: 0 }

/** The box's next state for a scroll to `top`, in a scroller that can go as far as `end`. */
export function footOnScroll(was: FootScroll, top: number, end: number): FootScroll {
  // An overscroll's bounce reads past either edge, and at either edge the box stands.
  if (top <= 0 || top >= end - 1) return { hidden: false, last: top, turn: top }
  if (top === was.last) return was
  const down = top > was.last
  const wasDown = was.last >= was.turn
  const turn = down === wasDown ? was.turn : was.last
  const hidden = down
    ? was.hidden || top - turn >= HIDE_AFTER_PX
    : was.hidden && turn - top < SHOW_AFTER_PX
  return { hidden, last: top, turn }
}
