/**
 * A canvas widget's metadata as the host sends it, and the bounds it holds a refresh to
 * (`plugin/canvases.py`). The words for sizes and refreshes are the
 * screens' own (`components/canvas-data.ts`). Import-light, so `scripts/test-canvas-constants.mjs`
 * checks it against the plugin.
 */

import { WIDGET_SIZES, type WidgetSize } from "./widget-sizes.ts"

export interface CanvasWidgetMeta {
  sizes: WidgetSize[]
  defaultSize: WidgetSize
  refreshMinutes: number
}

export const WIDGET_DEFAULT_SIZE: WidgetSize = "4x2"
export const WIDGET_DEFAULT_REFRESH_MINUTES = 30
export const WIDGET_MIN_REFRESH_MINUTES = 15
export const WIDGET_MAX_REFRESH_MINUTES = 1440

/** Short request prefilled when the reader taps "Add a widget" in Canvas Options; craft rules live in `canvas-craft/widget.md`. */
export const WIDGET_CREATE_PROMPT = "Add a home-screen widget view to this canvas."
/** What Add widget starts a canvas's box with, for the reader to say what it shows. */
export const ADD_WIDGET_ASK = "Add a home-screen widget to this canvas that shows: "

const SIZE_SET = new Set<string>(WIDGET_SIZES)

/** Clamps a refresh interval to the host's bounds (`0` for manual, or `[15, 1440]`). */
export function clampWidgetRefresh(minutes: number): number {
  if (!Number.isFinite(minutes)) return WIDGET_DEFAULT_REFRESH_MINUTES
  const rounded = Math.round(minutes)
  if (rounded <= 0) return 0
  return Math.min(WIDGET_MAX_REFRESH_MINUTES, Math.max(WIDGET_MIN_REFRESH_MINUTES, rounded))
}

/** Parses host wire metadata (`{ sizes, default_size, refresh_minutes }`) matching `canvases.normalize_widget_meta`. */
export function widgetMetaOf(raw: unknown): CanvasWidgetMeta | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const record = raw as Record<string, unknown>
  const rawSizes = Array.isArray(record.sizes) ? record.sizes : []
  const sizes = Array.from(
    new Set(
      rawSizes.filter((item): item is WidgetSize => typeof item === "string" && SIZE_SET.has(item)),
    ),
  )
  const resolvedSizes: WidgetSize[] = sizes.length > 0 ? sizes : [...WIDGET_SIZES]
  const rawDefault = record.default_size
  const defaultSize: WidgetSize =
    typeof rawDefault === "string" && resolvedSizes.includes(rawDefault as WidgetSize)
      ? (rawDefault as WidgetSize)
      : resolvedSizes.includes(WIDGET_DEFAULT_SIZE)
        ? WIDGET_DEFAULT_SIZE
        : resolvedSizes[0]
  const rawRefresh = record.refresh_minutes
  const validRefresh =
    typeof rawRefresh === "number" &&
    Number.isInteger(rawRefresh) &&
    (rawRefresh === 0 ||
      (rawRefresh >= WIDGET_MIN_REFRESH_MINUTES && rawRefresh <= WIDGET_MAX_REFRESH_MINUTES))
  const refreshMinutes = validRefresh ? rawRefresh : WIDGET_DEFAULT_REFRESH_MINUTES
  return {
    sizes: resolvedSizes,
    defaultSize,
    refreshMinutes,
  }
}

/**
 * When a widget's picture is drawn again, one rule for the board and the widget sheet: a new version,
 * its own refresh coming round (never, for one drawn by hand), or Refresh now (`nudge`).
 */
export function pictureStamp(
  version: number | undefined,
  refresh: number | undefined,
  now: number,
  nudge = 0,
) {
  const every = (refresh ?? WIDGET_DEFAULT_REFRESH_MINUTES) * 60_000
  return `${version ?? 0}:${every > 0 ? Math.floor(now / every) : 0}:${nudge}`
}
