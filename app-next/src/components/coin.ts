/**
 * The Coin: every bot's face in the redesign, drawn from five numbers rather than a picture. A lobed
 * disc in the bot's colour carries one of 24 signs, so two bots that share a colour still read apart
 * by their edge and their sign. The same numbers give the bot's hub its accent, which is why the
 * colours live in lib/face-colours.ts and not in the theme: they are the bots' own fixed palettes, the one place
 * AGENTS.md lets a colour sit outside the tokens.
 *
 * Light and dark are both written out as custom properties, and `HUB_CLASS` picks one by the `.dark`
 * class, so a face never has to ask which mode it is drawn in.
 */
import type { CSSProperties } from "react"

import { CATPPUCCIN } from "../lib/catppuccin.ts"
import type { AgentShape } from "../lib/face.ts"
import { accentForHue } from "../lib/face-colours.ts"

export { ACCENTS, HUES, accentForHue, accentKeyFor, type AccentName } from "../lib/face-colours.ts"

/** The cue round a face: turning while it works, a ring while it waits on you, a red ring when its last run failed, grey when away. Resting is eyes shut in its own colour, with no cue. */
export type FaceState = "idle" | "busy" | "waiting" | "failed" | "offline" | "resting"

/** What a Coin is made of. `tone` 0 is a filled disc with a white sign; 1 is pale with a deep sign. */
export interface CoinSpec {
  hue: number
  tone: 0 | 1
  glyph: number
  lobes: number
  phase: number
}

/** The 24 signs, on a 24 unit grid. Their order is the Coin maker's, so a bot's `glyph` is stable. */
export const GLYPHS = [
  "M12 2.5C13 9 15 11 21.5 12C15 13 13 15 12 21.5C11 15 9 13 2.5 12C9 11 11 9 12 2.5Z",
  "M14 2L5 13.5H11L9.5 22L19 10H13Z",
  "M4.5 19.5C4.5 9 11 4 20 4C20 13.5 15 19.5 4.5 19.5Z",
  "M15.5 3A9.3 9.3 0 1 0 21 15A7.4 7.4 0 1 1 15.5 3Z",
  "M12 2.5C16.5 8.5 19 11.5 19 14.8A7 7 0 0 1 5 14.8C5 11.5 7.5 8.5 12 2.5Z",
  "M12 20.5C5 15.5 2.8 11.8 2.8 8.6A4.8 4.8 0 0 1 12 6.4A4.8 4.8 0 0 1 21.2 8.6C21.2 11.8 19 15.5 12 20.5Z",
  "M9.3 3.5H14.7V9.3H20.5V14.7H14.7V20.5H9.3V14.7H3.5V9.3H9.3Z",
  "M12 3.5L21 19.5H3Z",
  "M12 2.5L20.5 12L12 21.5L3.5 12Z",
  "M3.2 12 a8.8 8.8 0 1 0 17.6 0 a8.8 8.8 0 1 0 -17.6 0Z M8.2 12 a3.8 3.8 0 1 1 7.6 0 a3.8 3.8 0 1 1 -7.6 0Z",
  "M7.6 7.6 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0Z M12 12 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0Z M7.6 16.4 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0Z M3.2 12 a4.4 4.4 0 1 0 8.8 0 a4.4 4.4 0 1 0 -8.8 0Z",
  "M7 18.5A4.3 4.3 0 0 1 6.3 10A5.9 5.9 0 0 1 17.3 8.8A4.9 4.9 0 0 1 17.6 18.5Z",
  "M2.5 12C7 4.5 17 4.5 21.5 12C17 19.5 7 19.5 2.5 12Z M8.8 12 a3.2 3.2 0 1 0 6.4 0 a3.2 3.2 0 1 0 -6.4 0Z",
  "M4 18.5L3 7.5L8.3 11.3L12 4.5L15.7 11.3L21 7.5L20 18.5Z",
  "M12 2.5L20.2 7.25V16.75L12 21.5L3.8 16.75V7.25Z",
  "M14 3.5L20 5.2V9L16 7.9V16.4A4 4 0 1 1 14 13Z",
  "M5.5 3H8V4.5H19.5L16.3 9.5L19.5 14.5H8V21H5.5Z",
  "M12 2.5L20.5 11H15V21.5H9V11H3.5Z",
  "M3 9.5H21A9 9 0 0 1 3 9.5Z",
  "M6.5 4H17.5A2.5 2.5 0 0 1 20 6.5V17.5A2.5 2.5 0 0 1 17.5 20H6.5A2.5 2.5 0 0 1 4 17.5V6.5A2.5 2.5 0 0 1 6.5 4Z",
  "M12 2.5C16.8 2.5 18.4 6.2 18.4 10.4V14.3L20.6 17.6H3.4L5.6 14.3V10.4C5.6 6.2 7.2 2.5 12 2.5Z M9.2 19H14.8A2.8 2.8 0 0 1 9.2 19Z",
  "M3.5 9L12 3.5L20.5 9V13L12 7.5L3.5 13Z M3.5 16L12 10.5L20.5 16V20L12 14.5L3.5 20Z",
  "M8.7 20.3A4.6 4.6 0 0 1 5.4 12.4L12.2 5.6A4.65 4.65 0 0 1 18.8 12.2L12 19A4.6 4.6 0 0 1 8.7 20.3Z",
  "M12 2.4 L14.59 9.04 L21.7 9.45 L16.18 13.96 L18 20.85 L12 17 L6 20.85 L7.82 13.96 L2.3 9.45 L9.41 9.04 Z",
]

/** What each sign is called where it cannot be seen: the Coin maker's radios and their labels. */
export const GLYPH_NAMES = [
  "Spark",
  "Bolt",
  "Leaf",
  "Moon",
  "Drop",
  "Heart",
  "Cross",
  "Triangle",
  "Diamond",
  "Ring",
  "Clover",
  "Cloud",
  "Eye",
  "Crown",
  "Hexagon",
  "Note",
  "Flag",
  "Arrow",
  "Bowl",
  "Tile",
  "Bell",
  "Chevrons",
  "Pill",
  "Star",
]

const round = (v: number) => Math.round(v * 100) / 100

/**
 * The disc's outline: a circle of radius 17 on a 48 unit box whose edge swells `lobes` times. An
 * away bot's Coin goes round (`amp` 0), so its outline says "not here" as well as its colour.
 */
export function coinPath(lobes: number, phase: number, amp = 0.075): string {
  const points: string[] = []
  for (let i = 0; i < 120; i++) {
    const t = (i / 120) * Math.PI * 2
    const r = 17 * (1 + amp * Math.sin(lobes * t + phase * Math.PI * 2))
    points.push(`${round(24 + r * Math.sin(t))} ${round(24 - r * Math.cos(t))}`)
  }
  return `M${points.join(" L")} Z`
}

/**
 * The two outlines only an agent's coin wears (`AGENT_SHAPES` in lib/face.ts), on the same 48 unit
 * box: Claude's terminal, a window whose title bar holds three dots, and Codex's dewdrop, a soft drop
 * pointing up. Each says where its eyes sit, since neither body is centred like a disc.
 */
export const AGENT_OUTLINES: Record<AgentShape, { d: string; eyeY: number }> = {
  terminal: { d: "M12 9H36Q41 9 41 14V34Q41 39 36 39H12Q7 39 7 34V14Q7 9 12 9Z", eyeY: 27.4 },
  dewdrop: {
    d: "M22.8 8.5Q24 7 25.2 8.5C30.2 14.6 38 20 38 27A14 14 0 0 1 10 27C10 20 17.8 14.6 22.8 8.5Z",
    eyeY: 25.6,
  },
}

/** The terminal's title bar, drawn over its body in a shade of the coin and dotted in its ink. */
export const TERMINAL_BAR = "M7 17V14Q7 9 12 9H36Q41 9 41 14V17Z"
export const TERMINAL_DOTS = [11.6, 15.4, 19.2]

/** A face's outline: its agent's own where it has one, else its lobed or plain disc. */
export function outlineOf(face: { lobes: number; turn: number; shape?: AgentShape }): string {
  if (face.shape) return AGENT_OUTLINES[face.shape].d
  return coinPath(face.lobes, face.turn, face.lobes ? 0.075 : 0)
}

/** Where a face's eyes sit on the 48 unit box. */
export const eyeLineOf = (face: { shape?: AgentShape }) =>
  face.shape ? AGENT_OUTLINES[face.shape].eyeY : 22.4

const fix = (v: number) => v.toFixed(3)

const alphaHex = (alpha: number) =>
  Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, "0")

/** A bot's main colour: the hub's fill and the Coin's body, in Latte or Mocha. */
export const hubColor = (hue: number, alpha?: number, dark = false) => {
  const { hex } = accentForHue(hue, dark)
  return alpha === undefined ? hex : `${hex}${alphaHex(alpha)}`
}

/** The palette accent's chroma for a hue, kept for the formulas that still tint from it. */
export const chroma = (hue: number) => accentForHue(hue).c

/**
 * Every size a Coin face is drawn at: a member's signature 20, the working sticker 24, a sidebar
 * thread 28, a room's pair 30, the helper card 32, Roster's rows 40, the bot card and rail 44, the
 * default 48, the picture sheet 64, the header 70, an empty chat 72, the Coin maker 88 and the
 * profile 104.
 */
export const COIN_SIZES = [20, 24, 28, 30, 32, 40, 44, 48, 64, 70, 72, 88, 104] as const

/**
 * A hub's colours as custom properties, both modes at once. `--hub` is the bot's main colour (rings,
 * the send button, a selected place), `--hub-fg` its text on the page, `--hub-soft` the wash behind a
 * selected row; `--coin-*` are the Coin's own fills. An away bot is drawn in the palette's greys.
 */
export function hubStyle(hue: number, away = false): CSSProperties {
  const vars: Record<string, string> = away
    ? {
        "--hub-l": CATPPUCCIN.latte.overlay1.hex,
        "--hub-d": CATPPUCCIN.mocha.overlay1.hex,
        "--hub-fg-l": CATPPUCCIN.latte.subtext1.hex,
        "--hub-fg-d": CATPPUCCIN.mocha.subtext0.hex,
        "--hub-soft-l": `${CATPPUCCIN.latte.overlay1.hex}1f`,
        "--hub-soft-d": `${CATPPUCCIN.mocha.overlay1.hex}38`,
        "--coin-main-l": CATPPUCCIN.latte.overlay1.hex,
        "--coin-main-d": CATPPUCCIN.mocha.overlay1.hex,
        "--coin-pale-l": CATPPUCCIN.latte.mantle.hex,
        "--coin-pale-d": CATPPUCCIN.mocha.surface0.hex,
        "--coin-deep-l": CATPPUCCIN.latte.subtext1.hex,
        "--coin-deep-d": CATPPUCCIN.mocha.subtext0.hex,
        "--coin-white": CATPPUCCIN.latte.base.hex,
      }
    : (() => {
        const lat = accentForHue(hue, false)
        const moc = accentForHue(hue, true)
        return {
          "--hub-l": lat.hex,
          "--hub-d": moc.hex,
          "--hub-fg-l": `oklch(0.44 ${fix(lat.c * 0.95)} ${lat.h})`,
          "--hub-fg-d": `oklch(0.84 ${fix(moc.c * 0.7)} ${moc.h})`,
          "--hub-soft-l": hubColor(hue, 0.12, false),
          "--hub-soft-d": hubColor(hue, 0.22, true),
          "--coin-main-l": lat.hex,
          "--coin-main-d": moc.hex,
          "--coin-pale-l": `oklch(0.93 ${fix(lat.c * 0.3)} ${lat.h})`,
          "--coin-pale-d": `oklch(0.33 ${fix(moc.c * 0.4)} ${moc.h})`,
          "--coin-deep-l": `oklch(0.44 ${fix(lat.c * 0.95)} ${lat.h})`,
          "--coin-deep-d": `oklch(0.84 ${fix(moc.c * 0.7)} ${moc.h})`,
          "--coin-white": `oklch(0.99 0.01 ${lat.h})`,
        }
      })()
  return vars as CSSProperties
}

/** Picks each `-l` or `-d` property `hubStyle` wrote by the mode, so children read one name. */
export const HUB_CLASS =
  "[--hub:var(--hub-l)] [--hub-fg:var(--hub-fg-l)] [--hub-soft:var(--hub-soft-l)] [--coin-main:var(--coin-main-l)] [--coin-pale:var(--coin-pale-l)] [--coin-deep:var(--coin-deep-l)] dark:[--hub:var(--hub-d)] dark:[--hub-fg:var(--hub-fg-d)] dark:[--hub-soft:var(--hub-soft-d)] dark:[--coin-main:var(--coin-main-d)] dark:[--coin-pale:var(--coin-pale-d)] dark:[--coin-deep:var(--coin-deep-d)]"
