import { useCallback, useState } from "react"

import { Banner } from "@/components/banner"
import { Button } from "@/components/ui/button"
import {
  checkGalleryUpdate,
  updateClosed,
  updateFromGallery,
  type Canvas,
} from "@/lib/canvases"
import { GALLERY_CHECK_MS } from "@/lib/freshness"
import type { CanvasUpdateCheck } from "@/lib/hermes"
import { usePoll } from "@/lib/poll"
import { failed, type RefusalHold } from "@/lib/refusal"
import { quietly } from "@/lib/report"

/**
 * The notice a canvas installed from the Gallery wears once the store holds a newer version of it
 * (`canvas_gallery_updates`, ADR 0181). The answer is the host's about one canvas at one installed
 * version under one plugin version, so a change to any of the three asks again, and the check runs
 * on the page's own timer: an answer that expires is asked for again, not drawn as nothing.
 * Update writes the newer page as the canvas's next version, which Undo takes back; a version that
 * needs a newer plugin says so with nothing to press, and one the store no longer lists says that.
 */
export function GalleryUpdateBanner({
  canvas,
  enabled,
  plugin,
  refusal,
}: {
  canvas: Canvas
  enabled: boolean
  plugin: string | null
  /** The page's refusal, which an update the host refused is said in. */
  refusal: RefusalHold
}) {
  const installed = canvas.source?.version
  const [busy, setBusy] = useState(false)
  const [answer, setAnswer] = useState<CanvasUpdateCheck | undefined>()

  const ask = useCallback(
    (signal: AbortSignal) => {
      checkGalleryUpdate(canvas.id, signal).then(
        (found) => {
          if (signal.aborted) return
          setAnswer(found)
        },
        quietly("Checking a Gallery canvas's update"),
      )
    },
    [canvas.id],
  )

  usePoll(ask, GALLERY_CHECK_MS, [canvas.id, installed, plugin], {
    active: enabled && Boolean(installed),
  })

  if (!answer?.latest && answer?.listed !== false) return null
  const latest = answer.latest

  const update = async () => {
    if (busy) return
    setBusy(true)
    refusal.clear()
    try {
      await updateFromGallery(canvas.id)
      setAnswer(undefined)
    } catch (error) {
      refusal.refuse(failed(error, "Couldn't update this canvas."))
      // A refusal that says the store has nothing to offer would only repeat on the next press;
      // anything else — a build working, a host that didn't answer — leaves the notice standing.
      if (updateClosed(error)) setAnswer(undefined)
    } finally {
      setBusy(false)
    }
  }

  const said = !latest
    ? "This canvas is no longer in the Gallery."
    : answer.needs
      ? `Version ${latest} is in the Gallery. It needs plugin ${answer.needs}.`
      : `Version ${latest} is in the Gallery.`

  return (
    <Banner
      tone="info"
      className="mb-2"
      actionKind="button"
      action={
        !latest || answer.needs ? undefined : (
          <Button
            size="sm"
            variant="outline"
            type="button"
            data-canvas-update
            disabled={busy || Boolean(canvas.build)}
            onClick={() => void update()}
          >
            Update
          </Button>
        )
      }
    >
      <span data-canvas-update-notice={latest ?? "unlisted"}>{said}</span>
    </Banner>
  )
}
