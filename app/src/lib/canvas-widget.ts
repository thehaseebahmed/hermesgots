/**
 * Pure widget metadata, formatting, and sizing helpers shared by Canvas options, the widget preview
 * sheet, and Android widget pinning (`plugin/canvases.py`, `plugin/canvas_widgets.py`).
 *
 * Kept DOM-free and import-light so `scripts/test-canvas-widget.mjs` runs it as a unit test.
 */

import { WIDGET_SIZES, type CanvasWidgetSize } from "./canvas-document.ts"

export interface CanvasWidgetMeta {
  sizes: CanvasWidgetSize[]
  defaultSize: CanvasWidgetSize
  refreshMinutes: number
}

export interface WidgetRefreshOption {
  minutes: number
  label: string
}

/** Standard refresh intervals offered in Canvas Options (0 means manual-only). */
export const WIDGET_REFRESH_OPTIONS: readonly WidgetRefreshOption[] = [
  { minutes: 15, label: "Every 15 minutes" },
  { minutes: 30, label: "Every 30 minutes" },
  { minutes: 60, label: "Every hour" },
  { minutes: 360, label: "Every 6 hours" },
  { minutes: 0, label: "Manual only" },
]

export const WIDGET_DEFAULT_SIZE: CanvasWidgetSize = "4x2"
export const WIDGET_DEFAULT_REFRESH_MINUTES = 30
export const WIDGET_MIN_REFRESH_MINUTES = 15
export const WIDGET_MAX_REFRESH_MINUTES = 1440

/** Preview box aspect and max-width classes matching each widget size class's render geometry. */
export const WIDGET_ASPECT: Record<CanvasWidgetSize, string> = {
  "2x2": "aspect-square max-w-[200px]",
  "4x2": "aspect-[356/170] max-w-[356px]",
  "4x4": "aspect-square max-w-[320px]",
}

/** Short request prefilled when the reader taps "Add a widget" in Canvas Options; craft rules live in `canvas-craft/widget.md`. */
export const WIDGET_CREATE_PROMPT = "Add a home-screen widget view to this canvas."

const SIZE_SET = new Set<string>(WIDGET_SIZES)

/** Formats a widget size class for UI labels (`2×2`, `4×2`, `4×4`). */
export function formatWidgetSize(size: CanvasWidgetSize): string {
  return size.replace("x", "×")
}

/** Formats a widget's supported sizes as a concise value line (`2×2, 4×2, 4×4`). */
export function formatWidgetSizes(sizes: readonly CanvasWidgetSize[]): string {
  return sizes.map(formatWidgetSize).join(", ")
}

/** Formats a refresh interval in minutes into a concise human label. */
export function formatWidgetRefresh(minutes: number): string {
  if (minutes === 0) return "Manual only"
  const exact = WIDGET_REFRESH_OPTIONS.find((option) => option.minutes === minutes)
  if (exact) return exact.label
  if (minutes < 60) return `Every ${minutes} minutes`
  if (minutes % 60 === 0) {
    const hours = minutes / 60
    return hours === 1 ? "Every hour" : `Every ${hours} hours`
  }
  return `Every ${minutes} minutes`
}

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
      rawSizes.filter(
        (item): item is CanvasWidgetSize => typeof item === "string" && SIZE_SET.has(item),
      ),
    ),
  )
  const resolvedSizes: CanvasWidgetSize[] = sizes.length > 0 ? sizes : [...WIDGET_SIZES]
  const rawDefault = record.default_size
  const defaultSize: CanvasWidgetSize =
    typeof rawDefault === "string" && resolvedSizes.includes(rawDefault as CanvasWidgetSize)
      ? (rawDefault as CanvasWidgetSize)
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
  return { sizes: resolvedSizes, defaultSize, refreshMinutes }
}
