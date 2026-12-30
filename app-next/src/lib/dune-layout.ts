/**
 * The Dune box's geometry as plain numbers: how tall the box stands, where its transcript starts
 * and ends, and how many whole lines the transcript viewport holds. Kept out of the React
 * component so a test can prove the transcript never cuts a line in half and never runs under the
 * composer's footer controls.
 */

/** The composer's footer row: 8 px padding, the 44 px controls, and a 6 px gap above them. */
export const DICTATION_FOOTER_INSET = 8 + 44 + 6

/** The unscaled figures the adapted original design drew the box with. */
const BORDER = 2
const TEXT_TOP = 15.75
const TEXT_BOTTOM = 48
const LINE = 20.5
/** Whole lines the transcript keeps above the composer's footer. */
const FOOTER_LINES = 4
const BASE_W = 440
const MIN_ROOM = 200
const SCALE_MIN = 0.82
const SCALE_MAX = 1.1
const SCALE_BASE = 390
const MAX_WIDTH = 560

export interface DuneFit {
  /** Type scale, 1 means 16 px type. */
  s: number
  /** Box width in CSS px. */
  w: number
}

/**
 * The Dune box's width and type scale for a root `cw` wide. The standalone atom keeps a side
 * gutter and a 560 px cap; `fill` (the composer panel) uses the whole width instead.
 */
export function duneFit(
  cw: number,
  { size, gutter, fill = false }: { size?: number; gutter: number; fill?: boolean },
): DuneFit {
  if (size !== undefined) {
    return { s: size, w: Math.max(MIN_ROOM * size, Math.min(BASE_W * size, cw - 2 * gutter)) }
  }
  const room = Math.max(MIN_ROOM, fill ? cw : cw - 2 * gutter)
  const s = Math.max(SCALE_MIN, Math.min(SCALE_MAX, room / SCALE_BASE))
  return { s, w: fill ? room : Math.min(room, MAX_WIDTH) }
}

export interface DuneLayout {
  /** Box height in CSS px, border included. */
  h: number
  /** The transcript's top offset inside the box's padding box. */
  textTop: number
  /** The transcript viewport's height. */
  textHeight: number
  /** The transcript's bottom inset inside the box's padding box. */
  textBottom: number
  /** How many whole lines the transcript viewport holds. */
  lines: number
  /** One line box's height. */
  lineHeight: number
}

/**
 * Measures the box and its transcript at `s` (16 px type at 1), in a box `w` wide. With
 * `footerInset` the transcript ends that far above the box's inside bottom; the box grows when
 * its base height is short of the four lines it keeps above the composer's controls.
 */
export function duneLayout(s: number, w: number, footerInset = 0): DuneLayout {
  const lineHeight = LINE * s
  const textTop = TEXT_TOP * s
  const textBottom = footerInset > 0 ? footerInset : TEXT_BOTTOM * s
  const base = Math.round((w < 400 * s ? 150 : 136) * s)
  let h = base
  let lines = Math.max(1, Math.floor((h - BORDER - textTop - textBottom) / lineHeight))
  if (footerInset > 0 && lines < FOOTER_LINES) {
    lines = FOOTER_LINES
    h = Math.max(base, Math.ceil(BORDER + textTop + textBottom + lines * lineHeight))
  }
  // A viewport of whole line boxes means bottom-anchored scrolling never cuts the top line.
  const textHeight = lines * lineHeight
  return { h, textTop, textHeight, textBottom, lines, lineHeight }
}

/**
 * The dune's mound height at a listening `level`, before it rises in (`rise`): the heap the level
 * gives, one text line shorter so its peak keeps space below the transcript's last line.
 */
export function duneMoundHeight(s: number, h: number, level: number, rise: number): number {
  const l = level < 0 ? 0 : level > 1 ? 1 : level
  return Math.max(0, h * (0.085 + 0.43 * l) - LINE * s) * rise
}
