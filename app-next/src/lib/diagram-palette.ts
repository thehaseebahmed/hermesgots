/**
 * What a diagram is drawn with, read off the element it will stand in: the colours this app resolves
 * there, and the surface underneath it. One rule for every drawing, so a diagram in a reply, in the
 * Previewer's notes and in the work row all read the surface they really stand on.
 */
import {
  contrast,
  DIAGRAM_TOKENS,
  inkOn,
  readColour,
  type DiagramPalette,
} from "@/lib/mermaid-theme"
import { toHex } from "@/lib/theme"

export function paletteOf(element: HTMLElement): DiagramPalette {
  const style = getComputedStyle(element)
  const tokens: Record<string, string> = {}
  for (const name of DIAGRAM_TOKENS) {
    const value = style.getPropertyValue(`--${name}`).trim()
    const colour = value && readColour(toHex(value))
    if (colour) tokens[name] = colour
  }
  const surface = surfaceOf(element)
  return { surface, ink: wordsOn(style.color, surface), tokens }
}

/**
 * The colour a diagram's words are drawn in: the element's own where they read on the surface, and
 * otherwise the surface's own contrast. app-next's code block is dark in both modes while the words
 * around a reply are not, so the inherited colour cannot decide this on its own.
 */
function wordsOn(colour: string, surface: string) {
  const read = colour ? readColour(toHex(colour)) : undefined
  return read && contrast(read, surface) >= 4.5 ? read : inkOn(surface)
}

/**
 * The surface the diagram stands on: the first solid fill behind `element`, walked up from the
 * element itself — which on a reply's fence is the code block's own dark plate. A wash is walked
 * past, since a colour with an alpha has nothing a drawing could be laid on.
 */
export function surfaceOf(element: HTMLElement) {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const colour = readColour(toHex(getComputedStyle(node).backgroundColor))
    if (colour && colour.length === 7) return colour
  }
  return readColour(toHex(getComputedStyle(document.body).backgroundColor)) ?? "#ffffff"
}
