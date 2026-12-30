/** The sizes a canvas widget comes in, as a check report names them. */
export const WIDGET_SIZES = ["2x2", "4x2", "4x4"] as const
export type WidgetSize = (typeof WIDGET_SIZES)[number]

/** How many launcher cells a size spans, across and down. */
export const WIDGET_SPAN: Record<WidgetSize, [number, number]> = {
  "2x2": [2, 2],
  "4x2": [4, 2],
  "4x4": [4, 4],
}

/**
 * The size a drag over the launcher grid lands on: the one whose span is nearest the cells the
 * pointer covers, the smaller on a tie. A tall 2×4 isn't a size, so a narrow drag downward stays 2×2.
 */
export function nearestWidgetSize(cols: number, rows: number): WidgetSize {
  let best: WidgetSize = WIDGET_SIZES[0]
  let far = Infinity
  for (const size of WIDGET_SIZES) {
    const [c, r] = WIDGET_SPAN[size]
    const d = (c - cols) ** 2 + (r - rows) ** 2
    if (d < far) [best, far] = [size, d]
  }
  return best
}
