import type { CSSProperties } from "react"

import { accentForHue } from "./coin"

/**
 * A canvas's hue, as both-mode variables (the pattern `hubStyle` uses for a bot's colour): the
 * style sets a light and a dark value, and `CANVAS_HUE_CLASS` picks one by the app's mode.
 */
export function canvasHueStyle(hue: number): CSSProperties {
  const lat = accentForHue(hue, false)
  const moc = accentForHue(hue, true)
  return {
    "--cv-plate-l": `oklch(0.95 0.03 ${lat.h})`,
    "--cv-plate-d": `oklch(0.3 0.04 ${moc.h})`,
    "--cv-pale-l": `oklch(0.94 0.04 ${lat.h})`,
    "--cv-pale-d": `oklch(0.33 0.05 ${moc.h})`,
    "--cv-ink-l": `oklch(0.42 0.12 ${lat.h})`,
    "--cv-ink-d": `oklch(0.82 0.1 ${moc.h})`,
    "--cv-bar-l": `oklch(0.62 0.13 ${lat.h})`,
    "--cv-bar-d": `oklch(0.7 0.12 ${moc.h})`,
  } as CSSProperties
}

export const CANVAS_HUE_CLASS =
  "[--cv-plate:var(--cv-plate-l)] [--cv-pale:var(--cv-pale-l)] [--cv-ink:var(--cv-ink-l)] [--cv-bar:var(--cv-bar-l)] dark:[--cv-plate:var(--cv-plate-d)] dark:[--cv-pale:var(--cv-pale-d)] dark:[--cv-ink:var(--cv-ink-d)] dark:[--cv-bar:var(--cv-bar-d)]"
