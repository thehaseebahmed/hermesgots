/**
 * The geometry of the app's resize handles, one for Canvas's tiles, the widget sheet, the Mac
 * overlay's Resize and the phone Bubble's: four corners, each a rounded bracket in a 44 px target.
 */

/** Which way out of the box each corner points, in screen directions; the first is the keyboard's. */
export const CORNERS = [
  { side: 1, rise: -1, cursor: "cursor-nesw-resize" },
  { side: -1, rise: -1, cursor: "cursor-nwse-resize" },
  { side: 1, rise: 1, cursor: "cursor-nwse-resize" },
  { side: -1, rise: 1, cursor: "cursor-nesw-resize" },
] as const
export type Corner = (typeof CORNERS)[number]

/** A corner's target, and the gap between the box's edge and the bracket drawn round it. */
export const TARGET = 44
export const GAP = 6

/** The middle of a quarter circle of radius `r`, top right, from its centre. */
export function bracket(r: number) {
  const at = (degrees: number) => {
    const angle = (degrees * Math.PI) / 180
    return `${(r * Math.cos(angle)).toFixed(2)} ${(-r * Math.sin(angle)).toFixed(2)}`
  }
  return `M${at(75)} A${r} ${r} 0 0 1 ${at(15)}`
}

/** A haptic tick as a resize crosses into a new size, where the device has one. */
export const tick = () => navigator.vibrate?.(8)
