/**
 * Size picker and live preview sheet for pinning a Canvas widget to the Android home screen.
 *
 * Reuses `useWidgetRender` and `WidgetPreviewStage` from `canvas-widget-preview.tsx`, then passes
 * the rendered PNG alongside the canvas and bot credentials to `CanvasWidgetPlugin.pinWidget` so
 * the initial placeholder is replaced as soon as the launcher confirms the pin.
 */
import { useCallback, useState } from "react"

import { Banner } from "@/components/banner"
import { WidgetPreviewStage, useWidgetRender } from "@/components/canvas-widget-preview"
import { Chip, ChipRow } from "@/components/chip"
import { Popup, PopupContent, PopupHeader, PopupTitle } from "@/components/popup"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { CanvasMode, CanvasWidgetSize } from "@/lib/canvas-document"
import { formatWidgetSize, type CanvasWidgetMeta } from "@/lib/canvas-widget"
import { pinCanvasWidget } from "@/lib/canvas-widget-native"
import type { Canvas } from "@/lib/canvases"
import { dataUrlOf } from "@/lib/data-url"
import type { Profile } from "@/lib/db"

export function CanvasWidgetPinSheet({
  open,
  onOpenChange,
  canvas,
  widget,
  profile,
  mode,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  canvas: Canvas
  widget: CanvasWidgetMeta
  profile: Profile
  mode: CanvasMode
}) {
  const [size, setSize] = useState<CanvasWidgetSize>(widget.defaultSize)
  const [pinning, setPinning] = useState(false)

  const activeSize: CanvasWidgetSize = widget.sizes.includes(size) ? size : widget.defaultSize
  const { imageUrl, blobRef, loading, error, setError } = useWidgetRender({
    open,
    profile,
    canvasId: canvas.id,
    size: activeSize,
    mode,
  })

  const handlePin = useCallback(async () => {
    if (pinning) return
    setPinning(true)
    setError(null)
    try {
      const previewPng = blobRef.current
        ? await dataUrlOf(blobRef.current).catch(() => undefined)
        : undefined
      await pinCanvasWidget(
        { id: profile.id, baseUrl: profile.baseUrl, apiKey: profile.apiKey },
        canvas,
        {
          size: activeSize,
          previewPng,
          previewMode: mode,
        },
      )
      onOpenChange(false)
    } catch (err: unknown) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "Couldn't add this widget to your home screen.",
      )
    } finally {
      setPinning(false)
    }
  }, [
    pinning,
    blobRef,
    profile.id,
    profile.baseUrl,
    profile.apiKey,
    canvas,
    activeSize,
    mode,
    onOpenChange,
    setError,
  ])

  return (
    <Popup open={open} onOpenChange={onOpenChange}>
      <PopupContent>
        <PopupHeader>
          <PopupTitle>Add Widget to Home</PopupTitle>
        </PopupHeader>
        <div data-canvas-widget-pin-sheet className="flex flex-col gap-4 px-4 pb-4">
          {widget.sizes.length > 1 && (
            <ChipRow label="Widget size" role="radiogroup" className="justify-center">
              {widget.sizes.map((one) => (
                <Chip key={one} active={activeSize === one} onClick={() => setSize(one)}>
                  {formatWidgetSize(one)}
                </Chip>
              ))}
            </ChipRow>
          )}

          {error && <Banner tone="error">{error}</Banner>}

          <WidgetPreviewStage
            title={canvas.title}
            size={activeSize}
            mode={mode}
            imageUrl={imageUrl}
            loading={loading}
            variant="pin"
          />

          <div className="flex justify-center">
            <Button
              type="button"
              size="lg"
              data-widget-pin-confirm
              disabled={pinning}
              className="min-h-11 px-6"
              onClick={() => void handlePin()}
            >
              {pinning ? <Spinner className="size-4" /> : null}
              Add widget
            </Button>
          </div>
        </div>
      </PopupContent>
    </Popup>
  )
}
