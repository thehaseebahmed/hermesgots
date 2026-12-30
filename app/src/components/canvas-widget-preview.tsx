/**
 * Preview and refresh-interval sheets for a Canvas's home-screen widget view (`canvas_widgets.py`).
 *
 * `CanvasWidgetPreview` opens from Canvas Options' Preview widget row, fetching the host-rendered
 * PNG (`GET canvases/{id}/widget/render`) across supported sizes and light/dark modes with a
 * Refresh action (`POST canvases/{id}/widget/refresh`). `useWidgetRender` and `WidgetPreviewStage`
 * are shared with `CanvasWidgetPinSheet` so size/mode rendering, Blob caching, and preview surface
 * styling live in one place.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { RefreshCwIcon } from "lucide-react"

import { Banner } from "@/components/banner"
import { Chip, ChipRow } from "@/components/chip"
import { PickGroup, PickRow } from "@/components/pick-row"
import { PickSurface } from "@/components/pick-surface"
import { CentredTitle, Popup, PopupContent, PopupHeader } from "@/components/popup"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import type { CanvasMode, CanvasWidgetSize } from "@/lib/canvas-document"
import {
  WIDGET_ASPECT,
  WIDGET_REFRESH_OPTIONS,
  formatWidgetSize,
  type CanvasWidgetMeta,
} from "@/lib/canvas-widget"
import { serverConfig } from "@/lib/connection"
import type { Profile } from "@/lib/db"
import { refreshCanvasWidget, renderCanvasWidget } from "@/lib/hermes"
import { tell } from "@/lib/tell"

/**
 * Fetches and caches host-rendered widget PNGs keyed by `${size}:${mode}` while a sheet is open.
 * Keyed on primitive connection fields so unrelated Dexie live-query emissions of `profile` never
 * trigger redundant host renders.
 */
export function useWidgetRender({
  open,
  profile,
  canvasId,
  size,
  mode,
  nonce = 0,
}: {
  open: boolean
  profile: Pick<Profile, "baseUrl" | "apiKey">
  canvasId: string
  size: CanvasWidgetSize
  mode: CanvasMode
  nonce?: number
}) {
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const blobRef = useRef<Blob | null>(null)
  const cacheRef = useRef<Map<string, Blob>>(new Map())
  const cacheEpochRef = useRef<string>("")

  const config = useMemo(
    () => serverConfig({ baseUrl: profile.baseUrl, apiKey: profile.apiKey }),
    [profile.baseUrl, profile.apiKey],
  )

  useEffect(() => {
    const epoch = `${config.baseUrl}|${config.apiKey}|${canvasId}|${nonce}`
    if (cacheEpochRef.current !== epoch) {
      cacheRef.current.clear()
      cacheEpochRef.current = epoch
    }

    if (!open) {
      blobRef.current = null
      setImageUrl(null)
      setLoading(false)
      return
    }

    const key = `${size}:${mode}`
    const cached = cacheRef.current.get(key)
    if (cached) {
      blobRef.current = cached
      const objectUrl = URL.createObjectURL(cached)
      setImageUrl(objectUrl)
      setError(null)
      setLoading(false)
      return () => {
        URL.revokeObjectURL(objectUrl)
      }
    }

    const controller = new AbortController()
    let objectUrl: string | null = null
    blobRef.current = null
    setImageUrl(null)
    setLoading(true)
    setError(null)
    void renderCanvasWidget(config, canvasId, {
      size,
      mode,
      signal: controller.signal,
    })
      .then((blob) => {
        if (controller.signal.aborted) return
        cacheRef.current.set(key, blob)
        blobRef.current = blob
        objectUrl = URL.createObjectURL(blob)
        setImageUrl(objectUrl)
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        blobRef.current = null
        setImageUrl(null)
        setError(err instanceof Error && err.message ? err.message : "Couldn't render widget.")
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => {
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [open, config, canvasId, size, mode, nonce])

  return { config, imageUrl, blobRef, loading, error, setError }
}

/** Shared preview stage used by `CanvasWidgetPreview` and `CanvasWidgetPinSheet`. */
export function WidgetPreviewStage({
  title,
  size,
  mode,
  imageUrl,
  loading,
  variant = "preview",
}: {
  title: string
  size: CanvasWidgetSize
  mode: CanvasMode
  imageUrl: string | null
  loading: boolean
  variant?: "preview" | "pin"
}) {
  const skeletonAttr =
    variant === "pin"
      ? { "data-widget-pin-skeleton": "" }
      : { "data-widget-preview-skeleton": "" }
  const imageAttr =
    variant === "pin" ? { "data-widget-pin-image": "" } : { "data-widget-preview-image": "" }

  return (
    <div
      className={`flex min-h-[190px] items-center justify-center rounded-2xl p-4 ${
        mode === "dark" ? "bg-background" : "bg-muted/60"
      }`}
    >
      {loading && !imageUrl ? (
        <Skeleton {...skeletonAttr} className={`w-full rounded-2xl ${WIDGET_ASPECT[size]}`} />
      ) : imageUrl ? (
        <img
          src={imageUrl}
          alt={`${title} ${formatWidgetSize(size)} ${mode} widget`}
          {...imageAttr}
          className={`w-full rounded-2xl border border-border/60 shadow-sm ${WIDGET_ASPECT[size]}`}
        />
      ) : (
        <p className="text-sm text-muted-foreground">No preview available.</p>
      )}
    </div>
  )
}

export function CanvasWidgetPreview({
  open,
  onOpenChange,
  canvasId,
  canvasTitle,
  widget,
  profile,
  initialMode,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  canvasId: string
  canvasTitle: string
  widget: CanvasWidgetMeta
  profile: Profile
  initialMode: CanvasMode
}) {
  const [size, setSize] = useState<CanvasWidgetSize>(widget.defaultSize)
  const [mode, setMode] = useState<CanvasMode>(initialMode)
  const [refreshing, setRefreshing] = useState(false)
  const [nonce, setNonce] = useState(0)

  const activeSize: CanvasWidgetSize = widget.sizes.includes(size) ? size : widget.defaultSize
  const { config, imageUrl, loading, error, setError } = useWidgetRender({
    open,
    profile,
    canvasId,
    size: activeSize,
    mode,
    nonce,
  })

  const handleRefresh = useCallback(async () => {
    if (refreshing) return
    setRefreshing(true)
    setError(null)
    try {
      await refreshCanvasWidget(config, canvasId, { size: activeSize, mode })
      setNonce((n) => n + 1)
      tell.success("Widget refreshed")
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message ? err.message : "Couldn't refresh widget."
      setError(message)
    } finally {
      setRefreshing(false)
    }
  }, [refreshing, config, canvasId, activeSize, mode, setError])

  return (
    <Popup open={open} onOpenChange={onOpenChange}>
      <PopupContent>
        <PopupHeader className="relative flex-row items-center justify-end gap-0 pt-3 pb-3 pl-3 pr-3 lg:pr-14">
          <CentredTitle>Widget preview</CentredTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Refresh widget"
            data-widget-preview-refresh
            disabled={loading || refreshing}
            onClick={() => void handleRefresh()}
            className="size-11 shrink-0 rounded-full"
          >
            {refreshing ? (
              <Spinner className="size-4" />
            ) : (
              <RefreshCwIcon className="size-4" />
            )}
          </Button>
        </PopupHeader>
        <div data-canvas-widget-preview className="flex flex-col gap-4 px-4 pb-4">
          <div className="flex flex-col gap-2">
            {widget.sizes.length > 1 && (
              <ChipRow label="Widget size" role="radiogroup">
                {widget.sizes.map((one) => (
                  <Chip key={one} active={activeSize === one} onClick={() => setSize(one)}>
                    {formatWidgetSize(one)}
                  </Chip>
                ))}
              </ChipRow>
            )}
            <ChipRow label="Widget appearance" role="radiogroup">
              <Chip active={mode === "light"} onClick={() => setMode("light")}>
                Light
              </Chip>
              <Chip active={mode === "dark"} onClick={() => setMode("dark")}>
                Dark
              </Chip>
            </ChipRow>
          </div>

          {error && <Banner tone="error">{error}</Banner>}

          <WidgetPreviewStage
            title={canvasTitle}
            size={activeSize}
            mode={mode}
            imageUrl={imageUrl}
            loading={loading}
            variant="preview"
          />
        </div>
      </PopupContent>
    </Popup>
  )
}

export function CanvasWidgetRefreshPicker({
  open,
  onOpenChange,
  value,
  disabled,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  value: number
  disabled?: boolean
  onPick: (minutes: number) => void
}) {
  return (
    <PickSurface
      open={open}
      onOpenChange={onOpenChange}
      title="Refresh interval"
      data={{ "data-canvas-widget-refresh-picker": "" }}
    >
      <PickGroup mode="choose" label="Refresh interval">
        {WIDGET_REFRESH_OPTIONS.map((option) => (
          <PickRow
            key={option.minutes}
            title={option.label}
            selected={option.minutes === value}
            disabled={disabled}
            onPick={() => {
              onPick(option.minutes)
              onOpenChange(false)
            }}
          />
        ))}
      </PickGroup>
    </PickSurface>
  )
}
